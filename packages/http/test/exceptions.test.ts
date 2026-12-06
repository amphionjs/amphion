import { Application, Exception, ServiceProvider } from '@amphion/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ExceptionHandler,
  Exceptions,
  formatError,
  type HttpContext,
  HttpServer,
  HttpServiceProvider,
  Route,
} from '../src/index.ts'
import { serve } from './helpers.ts'

let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  errors.mockRestore()
})

class PaymentDeclined extends Exception {
  static override status = 500
  static override code: string | undefined = 'E_PAYMENT_DECLINED'
}

class Noise extends Error {}

const json = { headers: { accept: 'application/json' } }

describe('withExceptions()', () => {
  it('renders errors of one class with a callback, and others by default', async () => {
    const { app, url } = await bootWith(
      (exceptions) => {
        exceptions.render(PaymentDeclined, (error, { response }) =>
          response.status(402).json({ declined: error.message }),
        )
        exceptions.render(() => undefined) // falls through
      },
      () => {
        Route.get('/pay', () => {
          throw new PaymentDeclined('Card expired')
        })
        Route.get('/other', () => {
          throw new Error('x')
        })
      },
    )
    const pay = await fetch(`${url}/pay`)
    expect(pay.status).toBe(402)
    expect(await pay.json()).toEqual({ declined: 'Card expired' })
    expect((await fetch(`${url}/other`)).status).toBe(500)
    await app.terminate()
  })

  it('reports with callbacks, skips dontReport classes, and lets a callback stop the log', async () => {
    const seen: string[] = []
    const { app, url } = await bootWith(
      (exceptions) => {
        exceptions.dontReport(Noise)
        exceptions.report(PaymentDeclined, (error) => {
          seen.push(`payment ${error.code}`)
          return false
        })
        exceptions.report((error) => {
          seen.push(`any ${(error as Error).message}`)
        })
      },
      () => {
        Route.get('/pay', () => {
          throw new PaymentDeclined('declined')
        })
        Route.get('/noise', () => {
          throw new Noise('ignored')
        })
        Route.get('/crash', () => {
          throw new Error('crash')
        })
      },
    )
    await fetch(`${url}/pay`)
    await fetch(`${url}/noise`)
    await fetch(`${url}/crash`)
    expect(seen).toEqual(['payment E_PAYMENT_DECLINED', 'any crash'])
    expect(errors).toHaveBeenCalledTimes(1)
    expect(String(errors.mock.calls[0]?.[0])).toContain('Error: crash')
    await app.terminate()
  })

  it('renders JSON when shouldRenderJsonWhen says so', async () => {
    const { app, url } = await bootWith(
      (exceptions) => exceptions.shouldRenderJsonWhen((ctx) => ctx.request.is('api/*')),
      () => {
        Route.get('/api/missing', () => {
          throw new Exception('Gone', { status: 410 })
        })
      },
    )
    const response = await fetch(`${url}/api/missing`)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ message: 'Gone' })
    await app.terminate()
  })

  it('applies to an app handler bound in a provider', async () => {
    class Handler extends ExceptionHandler {
      override async render(error: unknown, ctx: HttpContext) {
        if (error instanceof Noise) {
          ctx.response.status(418).send('teapot')
          return
        }
        await super.render(error, ctx)
      }
    }
    class AppServiceProvider extends ServiceProvider {
      register() {
        this.app.singleton(ExceptionHandler, Handler)
      }
    }
    const { app, url } = await bootWith((exceptions) =>
      exceptions.render(PaymentDeclined, () => 'from config'), () => {
      Route.get('/noise', () => {
        throw new Noise()
      })
      Route.get('/pay', () => {
        throw new PaymentDeclined()
      })
    }, [AppServiceProvider])
    expect(app.make(ExceptionHandler)).toBeInstanceOf(Handler)
    expect(await (await fetch(`${url}/noise`)).text()).toBe('teapot')
    expect(await (await fetch(`${url}/pay`)).text()).toBe('from config')
    await app.terminate()
  })
})

describe('error pages', () => {
  it("shows Amphion's error page with app.debug outside production, under a nonce CSP and without secrets", async () => {
    const { request } = await serve({
      environment: 'local',
      config: { app: { debug: true } },
      routes: () =>
        Route.get('/fail', () => {
          throw new TypeError('<b>details</b>')
        }),
    })
    // Built at runtime: the page shows this file's source around the throw, so literals would
    // appear in it whatever the redaction does.
    const token = ['top', 'secret', 'token'].join('-')
    const cookie = ['secret', 'cookie'].join('-')
    const response = await request(`/fail?api_token=${token}&page=2`, {
      headers: { authorization: `Bearer ${token}`, cookie: `session=${cookie}` },
    })
    const html = await response.text()
    expect(response.status).toBe(500)
    expect(html).toContain('&lt;b&gt;details&lt;/b&gt;')
    expect(html).not.toContain('<b>details</b>')
    expect(html).not.toContain(token)
    expect(html).not.toContain(cookie)
    const csp = String(response.headers.get('content-security-policy'))
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
    expect(nonce).toBeTruthy()
    expect(csp).toContain("default-src 'none'")
    // Every script and style tag carries the nonce, so the CSP allows the page's own code only.
    const tags = [...html.matchAll(/<(script|style)\b[^>]*>/g)].map((match) => match[0])
    expect(tags.length).toBeGreaterThan(0)
    for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`)
    expect(csp).not.toContain('unsafe')
    expect(html).not.toMatch(/\son[a-z]+=/)
    // The source around the throw, from this test file, with the line marked.
    expect(html).toContain('exceptions.test.ts')
    expect(html).toContain('<span class="hit">')
    expect(html).toContain('throw new TypeError(&#39;&lt;b&gt;details&lt;/b&gt;&#39;)')
    expect(html).toContain('Copy as Markdown')
    expect(html).toContain('page=2')

    const debugJson = (await (await request('/fail', json)).json()) as Record<string, unknown>
    expect(debugJson).toMatchObject({ message: '<b>details</b>', exception: 'TypeError' })
    expect(Array.isArray(debugJson.stack)).toBe(true)
  })

  it('shows the simple page for 4xx errors and in production, with a strict CSP', async () => {
    const { request } = await serve({
      environment: 'production',
      config: { app: { debug: true } },
      routes: () =>
        Route.get('/fail', () => {
          throw new Error('secret detail')
        }),
    })
    const missing = await request('/nope')
    expect(missing.status).toBe(404)
    const csp = String(missing.headers.get('content-security-policy'))
    expect(csp).toMatch(
      /^default-src 'none'; style-src 'nonce-[^']+'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'$/,
    )
    const page = await missing.text()
    expect(page).toContain('404 Not Found')
    expect(page).toContain(`<style nonce="${/'nonce-([^']+)'/.exec(csp)?.[1]}">`)

    const failed = await request('/fail')
    const html = await failed.text()
    expect(html).toContain('500 Internal Server Error')
    expect(html).not.toContain('secret detail')
    expect(html).toContain(String(failed.headers.get('x-request-id')))
  })
})

describe('formatError', () => {
  it('prints the stack and causes, never other properties', () => {
    const cause = new Error('socket closed')
    const error = Object.assign(new Error('query failed', { cause }), {
      config: { headers: { authorization: 'Bearer leaked' } },
    })
    const text = formatError(error)
    expect(text).toContain('Unhandled error')
    expect(text).toContain('Error: query failed')
    expect(text).toContain('Caused by: Error: socket closed')
    expect(text).not.toContain('leaked')
    expect(formatError('a string')).toContain('a string')
  })

  it('exposes Exceptions as the withExceptions() API', () => {
    const handler = new ExceptionHandler(Application.configure({ basePath: '/tmp' }).create())
    expect(new Exceptions(handler).handler).toBe(handler)
  })
})

async function bootWith(
  configure: (exceptions: Exceptions) => void,
  routes: () => void,
  providers: (typeof ServiceProvider & (new (app: Application) => ServiceProvider))[] = [],
): Promise<{ app: Application; url: string }> {
  const app = Application.configure({ basePath: import.meta.dirname })
    .withProviders([HttpServiceProvider, ...providers])
    .withEnvironment('testing')
    .withRouting({ web: routes })
    .withExceptions(configure)
    .create()
  await app.boot()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  return { app, url: `http://127.0.0.1:${port}` }
}

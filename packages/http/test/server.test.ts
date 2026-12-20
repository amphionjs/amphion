import { connect } from 'node:net'
import { NoRequestScopeException, resolve as resolveToken } from '@amphion/core'
import {
  Encrypter,
  EncryptionServiceProvider,
  generateKey,
  MissingAppKeyException,
} from '@amphion/encryption'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpContext, HttpServer, HttpServiceProvider, Request, Route } from '../src/index.ts'
import { serve } from './helpers.ts'

let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  errors.mockRestore()
})

describe('request scope', () => {
  class CurrentUser {
    static inject = [Request] as const
    name: string
    constructor(request: Request) {
      this.name = String(request.header('x-user'))
    }
  }

  it('injects HttpContext, Request and scoped services per request', async () => {
    const { app, request } = await serve({
      routes: () => {
        Route.get('/me', (ctx) => ({
          same: resolveToken(HttpContext) === ctx && resolveToken(Request) === ctx.request,
          user: resolveToken(CurrentUser).name,
        }))
      },
    })
    app.scoped(CurrentUser)
    expect(await (await request('/me', { headers: { 'x-user': 'ann' } })).json()).toEqual({
      same: true,
      user: 'ann',
    })
    expect(() => app.make(HttpContext)).toThrow(NoRequestScopeException)
  })

  it('keeps 1,000 concurrent requests isolated from each other', async () => {
    class Session {
      static inject = [Request] as const
      user: string
      constructor(request: Request) {
        this.user = String(request.header('x-user'))
      }
    }
    const { app, request } = await serve({
      routes: () =>
        Route.get('/whoami', async () => {
          const before = resolveToken(Session).user
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 10))
          return {
            before,
            after: resolveToken(Session).user,
            ctx: resolveToken(HttpContext).request.header('x-user'),
          }
        }),
    })
    app.scoped(Session)
    const results = await Promise.all(
      Array.from({ length: 1000 }, async (_, index) => {
        const user = `user-${index}`
        const response = await request('/whoami', { headers: { 'x-user': user } })
        return { user, body: (await response.json()) as Record<string, string> }
      }),
    )
    for (const { user, body } of results)
      expect(body).toEqual({ before: user, after: user, ctx: user })
  })
})

describe('error pages', () => {
  it('hides 500 details in production and shows the request id', async () => {
    const { request } = await serve({
      environment: 'production',
      config: { app: { debug: true } },
      routes: () =>
        Route.get('/fail', () => {
          throw new Error('database password is hunter2')
        }),
    })
    const json = await request('/fail', { headers: { accept: 'application/json' } })
    const body = (await json.json()) as Record<string, unknown>
    expect(json.status).toBe(500)
    expect(body).toEqual({ message: 'Server Error', requestId: json.headers.get('x-request-id') })

    const html = await (await request('/fail')).text()
    expect(html).toContain('500 Internal Server Error')
    expect(html).not.toContain('hunter2')
    expect(errors).toHaveBeenCalled()
  })

  it('uses an error own render() and report(), and does not report 4xx', async () => {
    const reported: string[] = []
    class PaymentRequired extends Error {
      status = 402
      render({ response }: HttpContext) {
        response.status(402).json({ pay: true })
      }
      report() {
        reported.push('reported')
      }
    }
    const { request } = await serve({
      routes: () => {
        Route.get('/pay', () => {
          throw new PaymentRequired()
        })
        Route.get('/crash', () => {
          throw Object.assign(new PaymentRequired(), { status: 500 })
        })
      },
    })
    const response = await request('/pay')
    expect(response.status).toBe(402)
    expect(await response.json()).toEqual({ pay: true })
    expect(reported).toEqual([])
    await request('/crash')
    expect(reported).toEqual(['reported'])
    expect(errors).not.toHaveBeenCalled()
  })

  it('answers 500 when JSON serialization fails', async () => {
    const { request } = await serve({ routes: () => Route.get('/big', () => ({ n: 10n })) })
    expect((await request('/big')).status).toBe(500)
  })
})

describe('server', () => {
  it('serves the health route', async () => {
    const { Application } = await import('@amphion/core')
    const app = Application.configure({ basePath: import.meta.dirname })
      .withProviders([HttpServiceProvider])
      .withEnvironment('testing')
      .withRouting({ health: '/up' })
      .create()
    await app.boot()
    const server = app.make(HttpServer)
    const { port } = await server.listen(0, '127.0.0.1')
    const response = await fetch(`http://127.0.0.1:${port}/up`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('Application up')
    await app.terminate()
    expect(server.listening).toBe(false)
  })

  it('applies the header size limit', async () => {
    const { raw } = await serve({
      config: { http: { maxHeaderSize: '1kb' } },
      routes: () => Route.get('/', () => 'ok'),
    })
    const response = await raw('/', { headers: { 'x-big': 'x'.repeat(2000) } })
    expect(response.status).toBe(431)
  })

  it('drops connections that send headers too slowly', async () => {
    const { url } = await serve({
      config: { http: { headersTimeout: 200, requestTimeout: 200 } },
      routes: () => Route.get('/', () => 'ok'),
    })
    const port = Number(new URL(url).port)
    const reply = await new Promise<string>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => socket.write('GET / HTTP/1.1\r\nHost: x\r\n'))
      let data = ''
      socket.on('data', (chunk) => {
        data += chunk.toString()
      })
      socket.on('close', () => resolve(data))
    })
    expect(reply).toContain('408')
  }, 10_000)

  it('waits for requests in flight before shutting down', async () => {
    let release: () => void = () => {}
    const { app, request } = await serve({
      routes: () =>
        Route.get('/slow', async () => {
          await new Promise<void>((resolve) => {
            release = resolve
          })
          return 'finished'
        }),
    })
    const pending = request('/slow')
    await vi.waitFor(() => expect(release).not.toBe(undefined))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const terminating = app.terminate()
    release()
    expect(await (await pending).text()).toBe('finished')
    await terminating
    expect(app.make(HttpServer).listening).toBe(false)
  })

  it('closes the keep-alive connection of a request that finishes during shutdown', async () => {
    // Before the fix, Node closed only the connections idle when close() began; this one stayed
    // open until fetch() gave up on it, about 3 seconds later.
    let release: () => void = () => {}
    const { app, request } = await serve({
      routes: () =>
        Route.get('/slow', async () => {
          await new Promise<void>((resolve) => {
            release = resolve
          })
          return 'finished'
        }),
    })
    const pending = request('/slow')
    await vi.waitFor(() => expect(release).not.toBe(undefined))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const started = Date.now()
    const terminating = app.terminate()
    release()
    expect(await (await pending).text()).toBe('finished')
    await terminating
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('builds the encrypter at boot, so a missing APP_KEY fails before listening', async () => {
    await expect(
      serve({ providers: [EncryptionServiceProvider], routes: () => Route.get('/', () => '') }),
    ).rejects.toThrow(MissingAppKeyException)
    const { app } = await serve({
      providers: [EncryptionServiceProvider],
      config: { app: { key: generateKey() } },
      routes: () => Route.get('/', () => ''),
    })
    expect(app.make(Encrypter)).toBeInstanceOf(Encrypter)
  })
})

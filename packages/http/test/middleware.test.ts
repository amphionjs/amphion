import { ServiceProvider } from '@amphion/core'
import { describe, expect, it } from 'vitest'
import {
  type HttpContext,
  httpSetup,
  MiddlewareConfig,
  MiddlewareNotFoundException,
  type NextFn,
  Route,
} from '../src/index.ts'
import { serve } from './helpers.ts'

class Recorder {
  log: string[] = []
}

/** A class middleware that records before and after, with its parameters. */
class Trace {
  static inject = [Recorder] as const
  recorder: Recorder
  constructor(recorder: Recorder) {
    this.recorder = recorder
  }
  async handle(_ctx: HttpContext, next: NextFn, ...params: string[]) {
    this.recorder.log.push(`trace ${params.join('/')} before`)
    await next()
    this.recorder.log.push(`trace ${params.join('/')} after`)
  }
}

function named(name: string, log: string[]) {
  return async (_ctx: HttpContext, next: NextFn) => {
    log.push(`${name} before`)
    await next()
    log.push(`${name} after`)
  }
}

describe('order', () => {
  it('runs global, group and route middleware as an onion', async () => {
    const log: string[] = []
    const { request } = await serve({
      middleware: (middleware) => {
        middleware.append(named('global-2', log)).prepend(named('global-1', log))
        middleware.web({ append: [named('web', log)] })
        middleware.alias({ route: named('route', log) })
      },
      routes: () =>
        Route.get('/', () => {
          log.push('handler')
          return 'ok'
        }).middleware('route'),
    })
    expect(await (await request('/')).text()).toBe('ok')
    expect(log).toEqual([
      'global-1 before',
      'global-2 before',
      'web before',
      'route before',
      'handler',
      'route after',
      'web after',
      'global-2 after',
      'global-1 after',
    ])
  })

  it('resolves class middleware from the container and passes alias parameters', async () => {
    const recorder = new Recorder()
    const { app, request } = await serve({
      middleware: (middleware) => middleware.alias({ trace: Trace }),
      routes: () => Route.get('/', () => 'ok').middleware('trace:60,1'),
    })
    app.instance(Recorder, recorder)
    await request('/')
    expect(recorder.log).toEqual(['trace 60/1 before', 'trace 60/1 after'])
  })

  it('runs a middleware once even if listed twice, and lets routes skip middleware', async () => {
    const log: string[] = []
    const once = named('once', log)
    const skipped = named('skipped', log)
    const { request } = await serve({
      middleware: (middleware) => middleware.web({ append: [once, skipped] }),
      routes: () => {
        Route.get('/twice', () => 'ok').middleware(once)
        Route.get('/without', () => 'ok').withoutMiddleware(skipped)
      },
    })
    await request('/twice')
    expect(log).toEqual(['once before', 'skipped before', 'skipped after', 'once after'])
    log.length = 0
    await request('/without')
    expect(log).toEqual(['once before', 'once after'])
  })

  it('expands custom groups and refuses unknown names', async () => {
    const log: string[] = []
    const { request } = await serve({
      middleware: (middleware) => {
        middleware.alias({ a: named('a', log), b: named('b', log) })
        middleware.group('both', ['a', 'b'])
      },
      routes: () => Route.get('/', () => 'ok').middleware('both'),
    })
    await request('/')
    expect(log).toEqual(['a before', 'b before', 'b after', 'a after'])

    const config = new MiddlewareConfig()
    expect(() => config.resolve(['nope'])).toThrow(MiddlewareNotFoundException)
    config.group('loop', ['loop'])
    expect(() => config.resolve(['loop'])).toThrow('includes itself')
  })
})

describe("the app's withMiddleware()", () => {
  it('runs after providers, so it can remove middleware a package added', async () => {
    const log: string[] = []
    const packageMiddleware = named('package', log)
    class PackageProvider extends ServiceProvider {
      register(): void {
        httpSetup(this.app).middleware.web({ prepend: [packageMiddleware] })
      }
    }
    const kept = await serve({
      providers: [PackageProvider],
      routes: () => Route.get('/', () => 'ok'),
    })
    await kept.request('/')
    expect(log).toEqual(['package before', 'package after'])

    log.length = 0
    const removed = await serve({
      providers: [PackageProvider],
      routes: () => Route.get('/', () => 'ok'),
      middleware: (middleware) => middleware.web({ remove: [packageMiddleware] }),
    })
    expect(await (await removed.request('/')).text()).toBe('ok')
    expect(log).toEqual([])
  })

  it("runs before providers boot, so boot() code sees the app's middleware", async () => {
    let resolved = 0
    class BootReader extends ServiceProvider {
      boot(): void {
        resolved = httpSetup(this.app).middleware.resolve(['admin']).length
      }
    }
    await serve({
      providers: [BootReader],
      middleware: (middleware) => middleware.alias({ admin: named('admin', []) }),
    })
    expect(resolved).toBe(1)
  })
})

describe('control flow', () => {
  it('lets middleware answer without calling next()', async () => {
    let reached = false
    const { request } = await serve({
      routes: () =>
        Route.get('/', () => {
          reached = true
          return 'handler'
        }).middleware(({ response }) => {
          response.status(401).send('stopped')
        }),
    })
    const response = await request('/')
    expect(response.status).toBe(401)
    expect(await response.text()).toBe('stopped')
    expect(reached).toBe(false)
  })

  it('renders errors where they happen, so outer middleware still change the response', async () => {
    const { request } = await serve({
      middleware: (middleware) =>
        middleware.append(async ({ response }, next) => {
          response.header('x-before', 'kept')
          await next()
          response.header('x-after', String(response.statusCode))
        }),
      routes: () =>
        Route.get('/', () => {
          throw new Error('boom')
        }),
    })
    const response = await request('/', { headers: { accept: 'application/json' } })
    expect(response.status).toBe(500)
    expect(response.headers.get('x-before')).toBe('kept')
    expect(response.headers.get('x-after')).toBe('500')
    expect(await response.json()).toMatchObject({ message: 'Server Error' })
  })

  it('renders errors thrown by middleware', async () => {
    const { request } = await serve({
      middleware: (middleware) =>
        middleware.append(() => {
          throw Object.assign(new Error('Too many'), { status: 429 })
        }),
      routes: () => Route.get('/', () => 'ok'),
    })
    expect((await request('/')).status).toBe(429)
    expect((await request('/missing')).status).toBe(429)
  })

  it('refuses next() twice', async () => {
    const { request } = await serve({
      routes: () =>
        Route.get('/', () => 'ok').middleware(async (_ctx, next) => {
          await next()
          await next()
        }),
    })
    expect((await request('/')).status).toBe(500)
  })

  it('runs terminate() after the response is sent', async () => {
    const events: string[] = []
    class Audit {
      handle(_ctx: HttpContext, next: NextFn) {
        events.push('handle')
        return next()
      }
      terminate(ctx: HttpContext) {
        events.push(`terminate ${ctx.response.raw.writableEnded}`)
      }
    }
    const { request } = await serve({
      middleware: (middleware) => middleware.alias({ audit: Audit }),
      routes: () => Route.get('/', () => 'ok').middleware('audit'),
    })
    await (await request('/')).text()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(events).toEqual(['handle', 'terminate true'])
  })
})

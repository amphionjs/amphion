import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import { HttpServer, HttpServiceProvider, type Router } from '@amphion/http'
import { SessionServiceProvider } from '@amphion/session'
import { v } from '@amphion/validator'
import { ViteServiceProvider } from '@amphion/vite'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  always,
  deepMerge,
  defer,
  HandleInertiaRequests,
  Inertia,
  InertiaServiceProvider,
  type InferPageProps,
  inertia,
  location,
  merge,
  once,
  optional,
  type PageObject,
} from '../src/index.ts'

const fixture = join(import.meta.dirname, 'fixtures', 'app')

/** A folder inside the package, so copied apps resolve its dependencies (gitignored). */
function tempDir(): string {
  const parent = join(import.meta.dirname, '.tmp')
  mkdirSync(parent, { recursive: true })
  return mkdtempSync(join(parent, 'app-'))
}
const apps: Application[] = []
const cleanup: (() => void)[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
  for (const step of cleanup.splice(0)) step()
})

class AppInertia extends HandleInertiaRequests {
  override version(): string {
    return 'v1'
  }
  override async share(ctx: Parameters<HandleInertiaRequests['share']>[0]) {
    return {
      ...(await super.share(ctx)),
      appName: 'Amphion',
      auth: { user: { name: 'Ada', email: 'ada@example.com' }, can: { admin: false } },
      flash: () => ({ status: ctx.session.get('status', null) }),
    }
  }
}

interface Options {
  basePath?: string
  config?: Record<string, unknown>
  routes?: (router: Router) => void
  environment?: string
}

async function serve(options: Options = {}) {
  const app = Application.configure({ basePath: options.basePath ?? fixture })
    .withProviders([
      EncryptionServiceProvider,
      HttpServiceProvider,
      SessionServiceProvider,
      ViteServiceProvider,
      InertiaServiceProvider,
    ])
    .withConfig({
      app: { key: generateKey() },
      session: { driver: 'memory' },
      inertia: { ssr: { enabled: false } },
      ...options.config,
    })
    .withEnvironment(options.environment ?? 'testing')
    .withRouting({ web: (router: Router) => options.routes?.(router) })
    .withMiddleware((middleware) => {
      middleware.web({ append: [AppInertia] })
      middleware.validateCsrfTokens({ except: ['*'] })
    })
    .create()
  apps.push(app)
  await app.boot()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  const cookies = new Map<string, string>()
  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (cookies.size > 0)
      headers.set('cookie', [...cookies].map(([k, val]) => `${k}=${val}`).join('; '))
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      headers,
      redirect: 'manual',
    })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
    return response
  }
  const visit = async (
    path: string,
    headers: Record<string, string> = {},
    init: RequestInit = {},
  ) => {
    const response = await request(path, {
      ...init,
      headers: {
        'x-inertia': 'true',
        'x-inertia-version': 'v1',
        'x-requested-with': 'XMLHttpRequest',
        accept: 'text/html, application/xhtml+xml',
        ...headers,
      },
    })
    return response
  }
  return { app, request, visit }
}

function pageFrom(htmlText: string): PageObject {
  const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(
    htmlText,
  )?.[1]
  return JSON.parse(json ?? 'null') as PageObject
}

class UsersController {
  index() {
    return inertia('Users/Index', {
      users: [{ id: 1, name: 'Ada' }],
      count: () => [1].length,
      filters: optional(() => ({ search: '' })),
      stats: defer(async () => ({ total: 3 })),
    })
  }
  maybe(ctx: { request: { has(key: string): boolean } }) {
    if (ctx.request.has('x')) return { redirect: true }
    return inertia('Users/Maybe', { only: 'this' })
  }
}

describe('first visit', () => {
  it('renders the root view with the page object in a JSON script', async () => {
    const { request } = await serve({
      routes: (router) => router.get('/users', [UsersController, 'index']),
    })
    const response = await request('/users?page=2')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('vary')).toContain('X-Inertia')
    const text = await response.text()
    expect(text).toMatch(
      /^<!doctype html><html><head><title>App<\/title><\/head><body><script data-page="app"/,
    )
    expect(text).toContain('<div id="app"></div></body></html>')
    const page = pageFrom(text)
    expect(page).toEqual({
      component: 'Users/Index',
      props: {
        errors: {},
        appName: 'Amphion',
        auth: { user: { name: 'Ada', email: 'ada@example.com' }, can: { admin: false } },
        flash: { status: null },
        users: [{ id: 1, name: 'Ada' }],
        count: 1,
      },
      url: '/users?page=2',
      version: 'v1',
      deferredProps: { default: ['stats'] },
      sharedProps: ['errors', 'appName', 'auth', 'flash'],
    })
  })

  it('escapes </script> in props, so a value cannot end the element', async () => {
    const { request } = await serve({
      routes: (router) =>
        router.get('/xss', () => inertia('Xss', { name: '</script><script>alert(1)</script>' })),
    })
    const text = await (await request('/xss')).text()
    expect(text).not.toContain('</script><script>alert(1)')
    expect(pageFrom(text).props.name).toBe('</script><script>alert(1)</script>')
  })

  it('uses another root view and view data', async () => {
    const { request } = await serve({
      routes: (router) => {
        router.get('/admin', () => inertia('Admin').rootView('admin'))
        router.get('/titled', () => inertia('Titled').withViewData({ title: 'Hi <you>' }))
      },
    })
    expect(await (await request('/admin')).text()).toMatch(/^<main class="admin"><script/)
    expect(await (await request('/titled')).text()).toContain('<title>Hi &lt;you&gt;</title>')
  })
})

describe('Inertia requests', () => {
  it('get the page object as JSON with X-Inertia', async () => {
    const { visit } = await serve({
      routes: (router) => router.get('/users', [UsersController, 'index']),
    })
    const response = await visit('/users')
    expect(response.headers.get('x-inertia')).toBe('true')
    expect(response.headers.get('vary')).toContain('X-Inertia')
    const page = (await response.json()) as PageObject
    expect(page.component).toBe('Users/Index')
    expect(page.props.users).toEqual([{ id: 1, name: 'Ada' }])
    expect(page.props.filters).toBeUndefined()
  })

  it('resolve only the props a partial reload asks for, plus always() and errors', async () => {
    const counted = vi.fn(() => 1)
    const { visit } = await serve({
      routes: (router) =>
        router.get('/users', () =>
          inertia('Users/Index', {
            users: () => [1, 2],
            count: counted,
            filters: optional(() => ({ search: 'a' })),
            stats: defer(() => ({ total: 3 })),
            locale: always('en'),
          }),
        ),
    })
    const partial = { 'x-inertia-partial-component': 'Users/Index' }
    const only = (await (
      await visit('/users', { ...partial, 'x-inertia-partial-data': 'filters,stats' })
    ).json()) as PageObject
    expect(only.props).toEqual({
      errors: {},
      filters: { search: 'a' },
      stats: { total: 3 },
      locale: 'en',
    })
    expect(only.deferredProps).toBeUndefined()
    expect(counted).not.toHaveBeenCalled()

    const except = (await (
      await visit('/users', { ...partial, 'x-inertia-partial-except': 'users,auth,flash,appName' })
    ).json()) as PageObject
    expect(Object.keys(except.props).sort()).toEqual([
      'count',
      'errors',
      'filters',
      'locale',
      'stats',
    ])

    // Another component (the session expired and this is the login page): a full visit.
    const other = (await (
      await visit('/users', {
        'x-inertia-partial-component': 'Login',
        'x-inertia-partial-data': 'filters',
      })
    ).json()) as PageObject
    expect(other.props.users).toEqual([1, 2])
    expect(other.props.filters).toBeUndefined()
  })

  it('apply nested only and except paths', async () => {
    const { visit } = await serve({ routes: (router) => router.get('/me', () => inertia('Me')) })
    const headers = {
      'x-inertia-partial-component': 'Me',
      'x-inertia-partial-data': 'auth.user.name',
    }
    const page = (await (await visit('/me', headers)).json()) as PageObject
    expect(page.props.auth).toEqual({ user: { name: 'Ada' } })
    const without = (await (
      await visit('/me', {
        'x-inertia-partial-component': 'Me',
        'x-inertia-partial-data': 'auth',
        'x-inertia-partial-except': 'auth.can',
      })
    ).json()) as PageObject
    expect(without.props.auth).toEqual({ user: { name: 'Ada', email: 'ada@example.com' } })
  })

  it('label merged props, except the ones the client resets', async () => {
    const { visit } = await serve({
      routes: (router) =>
        router.get('/feed', () =>
          inertia('Feed', {
            posts: merge([{ id: 1 }]).matchOn('id'),
            notifications: merge(['n']).prepend(),
            conversations: deepMerge({ data: [] }),
            more: defer(() => [2]).merge(),
          }),
        ),
    })
    const page = (await (await visit('/feed')).json()) as PageObject
    expect(page.mergeProps).toEqual(['posts'])
    expect(page.prependProps).toEqual(['notifications'])
    expect(page.deepMergeProps).toEqual(['conversations'])
    expect(page.matchPropsOn).toEqual(['posts.id'])
    const reset = (await (
      await visit('/feed', {
        'x-inertia-partial-component': 'Feed',
        'x-inertia-partial-data': 'posts,more',
        'x-inertia-reset': 'posts',
      })
    ).json()) as PageObject
    expect(reset.mergeProps).toEqual(['more'])
    expect(reset.props.more).toEqual([2])
  })

  it('skip once() props the client already has', async () => {
    const plans = vi.fn(() => ['basic', 'pro'])
    const expires = new Date('2030-01-01T00:00:00Z')
    const { visit } = await serve({
      routes: (router) =>
        router.get('/pricing', () =>
          inertia('Pricing', {
            plans: once(plans, { expiresAt: expires }),
            countries: once(() => ['DE'], { key: 'geo' }),
          }),
        ),
    })
    const first = (await (await visit('/pricing')).json()) as PageObject
    expect(first.props.plans).toEqual(['basic', 'pro'])
    expect(first.onceProps).toEqual({
      plans: { prop: 'plans', expiresAt: expires.getTime() },
      geo: { prop: 'countries', expiresAt: null },
    })
    const again = (await (
      await visit('/pricing', { 'x-inertia-except-once-props': 'plans,geo' })
    ).json()) as PageObject
    expect(again.props.plans).toBeUndefined()
    expect(again.props.countries).toBeUndefined()
    expect(again.onceProps?.plans).toEqual({ prop: 'plans', expiresAt: expires.getTime() })
    expect(plans).toHaveBeenCalledTimes(1)
  })

  it('answer a stale asset version with 409 and keep the flash data', async () => {
    const { visit, request } = await serve({
      routes: (router) => {
        router.post('/save', ({ response }) =>
          response.redirect().to('/saved').with('status', 'Saved!'),
        )
        router.get('/saved', () => inertia('Saved'))
      },
    })
    expect((await request('/save', { method: 'POST' })).status).toBe(302)
    const stale = await visit('/saved', { 'x-inertia-version': 'old' })
    expect(stale.status).toBe(409)
    expect(stale.headers.get('x-inertia-location')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/saved$/)
    expect(stale.headers.get('x-inertia')).toBeNull()
    // The full reload that follows still sees the flash message.
    const page = pageFrom(await (await request('/saved')).text())
    expect(page.props.flash).toEqual({ status: 'Saved!' })
  })

  it('turn a 302 after PUT, PATCH or DELETE into 303, and send fragment redirects to the client', async () => {
    const { visit } = await serve({
      routes: (router) => {
        router.put('/users/1', ({ response }) => response.redirect('/users'))
        router.post('/users', ({ response }) => response.redirect('/users'))
        router.post('/docs', ({ response }) => response.redirect('/docs#install'))
      },
    })
    expect((await visit('/users/1', {}, { method: 'PUT' })).status).toBe(303)
    expect((await visit('/users', {}, { method: 'POST' })).status).toBe(302)
    const fragment = await visit('/docs', {}, { method: 'POST' })
    expect(fragment.status).toBe(409)
    expect(fragment.headers.get('x-inertia-redirect')).toBe('/docs#install')
    expect(fragment.headers.get('location')).toBeNull()
  })

  it('send validation errors back to the form, first message per field, in the named bag', async () => {
    const { visit } = await serve({
      routes: (router) => {
        router.get('/register', () => inertia('Register'))
        router.post('/register', async ({ request }) => {
          await request.validate(v.object({ email: v.string().email(), name: v.string() }))
          return { ok: true }
        })
      },
    })
    await visit('/register')
    const failed = await visit(
      '/register',
      { 'content-type': 'application/json', referer: '/register' },
      {
        method: 'POST',
        body: JSON.stringify({ email: 'nope' }),
      },
    )
    expect(failed.status).toBe(302)
    const page = (await (await visit('/register')).json()) as PageObject
    expect(page.props.errors).toEqual({
      email: 'The email field must be a valid email address.',
      name: 'The name field is required.',
    })
    await visit(
      '/register',
      { 'content-type': 'application/json', referer: '/register', 'x-inertia-error-bag': 'signup' },
      {
        method: 'POST',
        body: '{}',
      },
    )
    const bagged = (await (
      await visit('/register', { 'x-inertia-error-bag': 'signup' })
    ).json()) as PageObject
    expect(Object.keys(bagged.props.errors as object)).toEqual(['signup'])
  })

  it('location() makes the client load the URL itself', async () => {
    const { visit, request } = await serve({
      routes: (router) => router.get('/away', () => location('https://example.com/pay')),
    })
    const inertiaVisit = await visit('/away')
    expect(inertiaVisit.status).toBe(409)
    expect(inertiaVisit.headers.get('x-inertia-location')).toBe('https://example.com/pay')
    const plain = await request('/away')
    expect(plain.status).toBe(302)
    expect(plain.headers.get('location')).toBe('https://example.com/pay')
  })

  it('encrypt and clear the history', async () => {
    const { visit } = await serve({
      config: { inertia: { ssr: { enabled: false }, history: { encrypt: true } } },
      routes: (router) => {
        router.get('/secret', () => inertia('Secret'))
        router.get('/public', () => inertia('Public').encryptHistory(false))
        router.post('/logout', ({ response }) => {
          Inertia.clearHistory()
          return response.redirect('/public')
        })
      },
    })
    expect(((await (await visit('/secret')).json()) as PageObject).encryptHistory).toBe(true)
    const open = (await (await visit('/public')).json()) as PageObject
    expect('encryptHistory' in open).toBe(false)
    expect('clearHistory' in open).toBe(false)
    await visit('/logout', {}, { method: 'POST' })
    expect(((await (await visit('/public')).json()) as PageObject).clearHistory).toBe(true)
    expect('clearHistory' in ((await (await visit('/public')).json()) as object)).toBe(false)
  })

  it("use the Vite manifest's hash as the default version", async () => {
    const dir = tempDir()
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    cpSync(fixture, dir, { recursive: true })
    mkdirSync(join(dir, 'public/build'), { recursive: true })
    writeFileSync(join(dir, 'public/build/manifest.json'), '{}')
    const app = Application.configure({ basePath: dir })
      .withProviders([HttpServiceProvider, ViteServiceProvider, InertiaServiceProvider])
      .withConfig({ inertia: { ssr: { enabled: false } } })
      .withEnvironment('testing')
      .withRouting({ web: (router: Router) => router.get('/', () => inertia('Home')) })
      .create()
    apps.push(app)
    await app.boot()
    const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
    const page = (await (
      await fetch(`http://127.0.0.1:${port}/`, { headers: { 'x-inertia': 'true' } })
    ).json()) as PageObject
    // A stale version on the client: the server had no HandleInertiaRequests here, so no 409.
    expect(page.version).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('server-side rendering', () => {
  it('renders in the same process and falls back to the browser when it fails', async () => {
    const reports: unknown[] = []
    const { app, request } = await serve({
      config: { inertia: {} },
      routes: (router) => {
        router.get('/', () => inertia('Home', { name: 'Ada' }))
        router.get('/broken', () => inertia('Broken'))
      },
    })
    const { ExceptionHandler } = await import('@amphion/http')
    app.make(ExceptionHandler).reportable((error) => {
      reports.push(error)
      return false
    })
    const text = await (await request('/')).text()
    expect(text).toContain('<head><title data-inertia>Home</title><title>App</title>')
    expect(text).toContain('<div data-server-rendered="true" id="app"><h1>Home</h1></div>')
    expect(pageFrom(text).props.name).toBe('Ada')

    const broken = await (await request('/broken')).text()
    expect(broken).toContain('<div id="app"></div>')
    expect(String(reports[0])).toContain('window is not defined')
  })

  it('skips SSR while the Vite dev server runs', async () => {
    const dir = tempDir()
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    cpSync(fixture, dir, { recursive: true })
    mkdirSync(join(dir, 'public'), { recursive: true })
    writeFileSync(join(dir, 'public/hot'), 'http://localhost:5173')
    const { request } = await serve({
      basePath: dir,
      config: { inertia: {} },
      routes: (router) => router.get('/', () => inertia('Home')),
    })
    expect(await (await request('/')).text()).toContain('<div id="app"></div>')
  })

  it('can send pages to a separate SSR server, and render in the browser when it is down', async () => {
    const received: unknown[] = []
    const ssr: Server = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        received.push({ url: req.url, page: JSON.parse(body) })
        res.setHeader('content-type', 'application/json')
        res.end(
          JSON.stringify({
            head: ['<meta name="x" content="y">'],
            body: '<div id="app">remote</div>',
          }),
        )
      })
    })
    await new Promise<void>((resolve) => ssr.listen(0, '127.0.0.1', resolve))
    cleanup.push(() => ssr.close())
    const port = (ssr.address() as { port: number }).port
    const { request } = await serve({
      config: { inertia: { ssr: { url: `http://127.0.0.1:${port}` } } },
      routes: (router) => router.get('/', () => inertia('Home')),
    })
    const text = await (await request('/')).text()
    expect(text).toContain('<meta name="x" content="y">')
    expect(text).toContain('<div id="app">remote</div>')
    expect(received).toMatchObject([{ url: '/render', page: { component: 'Home' } }])

    const down = await serve({
      config: { inertia: { ssr: { url: 'http://127.0.0.1:1', timeout: 500 } } },
      routes: (router) => router.get('/', () => inertia('Home')),
    })
    const fallback = await (await down.request('/')).text()
    expect(fallback).toContain('<div id="app"></div>')
  })
})

describe('commands', () => {
  it('make:inertia-middleware writes the middleware', async () => {
    const dir = tempDir()
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const app = Application.configure({ basePath: dir })
      .withProviders([InertiaServiceProvider])
      .create()
    apps.push(app)
    const { exitCode } = await Lyre.call(app, 'make:inertia-middleware')
    expect(exitCode).toBe(0)
    const source = readFileSync(join(dir, 'app/Http/Middleware/HandleInertiaRequests.ts'), 'utf8')
    expect(source).toContain('export default class HandleInertiaRequests extends Middleware')
    // It loads (a class that shadowed its base would throw here).
    const loaded = (await import(join(dir, 'app/Http/Middleware/HandleInertiaRequests.ts'))) as {
      default: new () => HandleInertiaRequests
    }
    expect(new loaded.default()).toBeInstanceOf(HandleInertiaRequests)
  })
})

describe('types', () => {
  it('InferPageProps reads the props from the controller action', () => {
    type Props = InferPageProps<typeof UsersController, 'index'>
    expectTypeOf<Props['users']>().toEqualTypeOf<{ id: number; name: string }[]>()
    expectTypeOf<Props['count']>().toEqualTypeOf<number>()
    expectTypeOf<Props['filters']>().toEqualTypeOf<{ search: string } | undefined>()
    expectTypeOf<Props['stats']>().toEqualTypeOf<{ total: number } | undefined>()
    type Maybe = InferPageProps<typeof UsersController, 'maybe'>
    expectTypeOf<Maybe['only']>().toEqualTypeOf<string>()
  })
})

describe('found by the review', () => {
  it('with() never writes into the props object the route passed', async () => {
    const base = { title: 'Dashboard' }
    const { visit } = await serve({
      routes: (router) => {
        router.get('/me', ({ request }) =>
          request.has('user') ? inertia('Me', base).with('user', 'Alice') : inertia('Me', base),
        )
      },
    })
    expect(((await (await visit('/me?user=1')).json()) as PageObject).props.user).toBe('Alice')
    expect(base).toEqual({ title: 'Dashboard' })
    expect(((await (await visit('/me')).json()) as PageObject).props.user).toBeUndefined()
  })

  it('the Inertia facade outside a request throws E_NO_REQUEST_SCOPE', () => {
    expect(() => Inertia.share('x', 1)).toThrow(
      expect.objectContaining({ code: 'E_NO_REQUEST_SCOPE' }),
    )
  })
})

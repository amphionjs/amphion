import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import type { Router } from '@amphion/http'
import { vine } from '@amphion/validator'
import { describe, expect, it } from 'vitest'
import { serve, type TestServer } from '../../http/test/helpers.ts'
import {
  csrfField,
  csrfToken,
  type SessionConfig,
  SessionServiceProvider,
  ValidateCsrfToken,
} from '../src/index.ts'

/** A browser in miniature: keeps cookies between requests and never follows redirects. */
class Browser {
  readonly cookies = new Map<string, string>()
  readonly server: TestServer

  constructor(server: TestServer) {
    this.server = server
  }

  async request(path: string, init: RequestInit = {}): Promise<globalThis.Response> {
    const headers = new Headers(init.headers)
    if (this.cookies.size > 0) {
      headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    }
    const response = await this.server.request(path, { ...init, headers, redirect: 'manual' })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      const name = pair.slice(0, index)
      const value = pair.slice(index + 1)
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  /** Posts a form, as a browser would. */
  post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(fields).toString(),
    })
  }

  /** The CSRF token the app gave this browser, read through a page. */
  async token(): Promise<string> {
    const body = (await (await this.request('/token')).json()) as { token: string }
    return body.token
  }
}

interface RegisterPage {
  email: unknown
  password: unknown
  errors: Record<string, string[]>
}

function routes(router: Router): void {
  router.get('/token', () => ({ token: csrfToken() }))
  router.get('/form', () => `<form method="POST">${csrfField()}</form>`)
  router.get('/count', ({ session }) => ({ count: session.increment('count') }))
  router.post('/login', async ({ session }) => {
    await session.regenerate()
    session.put('user', 1)
    return { ok: true }
  })
  router.get('/whoami', ({ session }) => ({ user: session.get('user', null) }))
  router.post('/logout', async ({ session }) => {
    await session.invalidate()
    return { ok: true }
  })
  router.post('/submit', () => ({ ok: true }))
  router.post('/webhooks/stripe', () => ({ ok: true }))
  router.post('/register', async ({ request }) => {
    await request.validate(
      vine.object({
        email: vine.string().email(),
        password: vine.string().minLength(8),
      }),
    )
    return { ok: true }
  })
  router.get('/register', ({ request, session }) => ({
    email: request.old('email', null),
    password: request.old('password', null),
    errors: session.errors().messages(),
  }))
  router.post('/save', ({ response }) =>
    response.redirect().to('/saved').with('status', 'Profile updated!'),
  )
  router.get('/saved', ({ session }) => ({ status: session.get('status', null) }))
  router.get('/back', ({ response }) => response.redirect().back())
}

async function app(
  session: SessionConfig = { driver: 'memory' },
  environment = 'testing',
  appConfig: Record<string, unknown> = {},
) {
  const server = await serve({
    providers: [EncryptionServiceProvider, SessionServiceProvider],
    config: { app: { key: generateKey(), ...appConfig }, session },
    routes,
    api: (router) => {
      router.get('/no-session', ({ session: s }) => s.get('x'))
    },
    middleware: (middleware) => middleware.validateCsrfTokens({ except: ['webhooks/*'] }),
    environment,
  })
  return new Browser(server)
}

describe.each([
  ['memory', { driver: 'memory' }],
  ['cookie', { driver: 'cookie' }],
] as const)('sessions over HTTP (%s driver)', (_name, config) => {
  it('keeps data between requests through the session cookie', async () => {
    const browser = await app(config)
    expect(await (await browser.request('/count')).json()).toEqual({ count: 1 })
    expect(await (await browser.request('/count')).json()).toEqual({ count: 2 })
    // Another browser has its own session.
    const other = new Browser(browser.server)
    expect(await (await other.request('/count')).json()).toEqual({ count: 1 })
  })

  it('starts a new session when the cookie was tampered with', async () => {
    const browser = await app(config)
    await browser.request('/count')
    const cookie = browser.cookies.get('amphion_session') ?? ''
    browser.cookies.set('amphion_session', `${cookie.slice(0, -4)}AAAA`)
    expect(await (await browser.request('/count')).json()).toEqual({ count: 1 })
  })

  it('gives the session a new id on regenerate() and empties it on invalidate()', async () => {
    const browser = await app(config)
    const token = await browser.token()
    const before = browser.cookies.get('amphion_session')
    await browser.post('/login', { _token: token })
    expect(browser.cookies.get('amphion_session')).not.toBe(before)
    expect(await (await browser.request('/whoami')).json()).toEqual({ user: 1 })
    // The token changed with the id: the old one no longer works.
    expect((await browser.post('/logout', { _token: token })).status).toBe(419)
    await browser.post('/logout', { _token: await browser.token() })
    expect(await (await browser.request('/whoami')).json()).toEqual({ user: null })
  })
})

describe('the session cookie', () => {
  it('is encrypted, HttpOnly, SameSite=Lax and lasts the session lifetime', async () => {
    const browser = await app({ driver: 'memory', lifetime: '30m' })
    const response = await browser.request('/count')
    const line = response.headers.getSetCookie().find((c) => c.startsWith('amphion_session='))
    expect(line).toMatch(/HttpOnly/i)
    expect(line).toMatch(/SameSite=Lax/i)
    expect(line).toMatch(/Max-Age=1800/)
    expect(line).not.toMatch(/Secure/i)
    // The value is not the session id itself.
    expect(browser.cookies.get('amphion_session')).not.toMatch(/^[A-Za-z0-9_-]{40}$/)
  })

  it('is Secure in production', async () => {
    const browser = await app({ driver: 'memory' }, 'production')
    const response = await browser.request('/count')
    expect(response.headers.getSetCookie().join('\n')).toMatch(/amphion_session=[^\n]*Secure/i)
  })

  it('expires cookie-driver data after the lifetime even with expireOnClose', async () => {
    const browser = await app({ driver: 'cookie', expireOnClose: true, lifetime: 200 })
    expect(await (await browser.request('/count')).json()).toEqual({ count: 1 })
    expect(await (await browser.request('/count')).json()).toEqual({ count: 2 })
    // The browser keeps session cookies; a copy replayed later must not work.
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(await (await browser.request('/count')).json()).toEqual({ count: 1 })
  })

  it('has no Max-Age with expireOnClose', async () => {
    const browser = await app({ driver: 'memory', expireOnClose: true })
    const response = await browser.request('/count')
    const line = response.headers.getSetCookie().find((c) => c.startsWith('amphion_session='))
    expect(line).not.toMatch(/Max-Age/i)
  })
})

describe('CSRF protection', () => {
  it('lets reads through and refuses a form post without a token (419)', async () => {
    const browser = await app()
    expect((await browser.request('/count')).status).toBe(200)
    const response = await browser.post('/submit', {}, { accept: 'application/json' })
    expect(response.status).toBe(419)
    expect(await response.json()).toMatchObject({
      message: 'CSRF token mismatch.',
      code: 'E_CSRF_TOKEN_MISMATCH',
    })
  })

  it('accepts the token from the _token field, X-CSRF-TOKEN and X-XSRF-TOKEN', async () => {
    const browser = await app()
    const token = await browser.token()
    expect((await browser.post('/submit', { _token: token })).status).toBe(200)
    expect((await browser.post('/submit', {}, { 'x-csrf-token': token })).status).toBe(200)
    const xsrf = decodeURIComponent(browser.cookies.get('XSRF-TOKEN') ?? '')
    expect((await browser.post('/submit', {}, { 'x-xsrf-token': xsrf })).status).toBe(200)
  })

  it('refuses a token that differs by one character', async () => {
    const browser = await app()
    const token = await browser.token()
    const wrong = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')
    expect((await browser.post('/submit', { _token: wrong })).status).toBe(419)
    expect((await browser.post('/submit', { _token: token.slice(0, -1) })).status).toBe(419)
  })

  it("refuses another session's token", async () => {
    const browser = await app()
    const other = new Browser(browser.server)
    const theirs = await other.token()
    await browser.token()
    expect((await browser.post('/submit', { _token: theirs })).status).toBe(419)
  })

  it('refuses a cross-site request even with the right token', async () => {
    const browser = await app()
    const token = await browser.token()
    const crossSite = await browser.post(
      '/submit',
      { _token: token },
      { 'sec-fetch-site': 'cross-site' },
    )
    expect(crossSite.status).toBe(419)
    const otherOrigin = await browser.post(
      '/submit',
      { _token: token },
      { origin: 'https://evil.example' },
    )
    expect(otherOrigin.status).toBe(419)
    const sameOrigin = await browser.post(
      '/submit',
      { _token: token },
      {
        origin: browser.server.url,
        'sec-fetch-site': 'same-origin',
      },
    )
    expect(sameOrigin.status).toBe(200)
  })

  it('believes Sec-Fetch-Site over Origin, so a proxy that rewrites Host does not break forms', async () => {
    const browser = await app()
    const token = await browser.token()
    const proxied = await browser.post(
      '/submit',
      { _token: token },
      { origin: 'https://example.com', 'sec-fetch-site': 'same-origin' },
    )
    expect(proxied.status).toBe(200)
    const sibling = await browser.post(
      '/submit',
      { _token: token },
      { 'sec-fetch-site': 'same-site' },
    )
    expect(sibling.status).toBe(200)
  })

  it('accepts an Origin that matches app.url when the browser sends no Sec-Fetch-Site', async () => {
    const browser = await app({ driver: 'memory' }, 'testing', { url: 'https://example.com' })
    const token = await browser.token()
    const configured = await browser.post(
      '/submit',
      { _token: token },
      { origin: 'https://example.com' },
    )
    expect(configured.status).toBe(200)
    const other = await browser.post(
      '/submit',
      { _token: token },
      { origin: 'https://evil.example' },
    )
    expect(other.status).toBe(419)
  })

  it('refuses a forged X-XSRF-TOKEN', async () => {
    const browser = await app()
    const token = await browser.token()
    expect((await browser.post('/submit', {}, { 'x-xsrf-token': token })).status).toBe(419)
  })

  it('skips the paths listed in validateCsrfTokens({ except })', async () => {
    const browser = await app()
    expect((await browser.post('/webhooks/stripe', {})).status).toBe(200)
  })

  it('sends XSRF-TOKEN as a cookie scripts can read', async () => {
    const browser = await app()
    const response = await browser.request('/count')
    const line = response.headers.getSetCookie().find((c) => c.startsWith('XSRF-TOKEN='))
    expect(line).toBeDefined()
    expect(line).not.toMatch(/HttpOnly/i)
  })

  it('puts the token in a hidden field with csrfField()', async () => {
    const browser = await app()
    const page = await (await browser.request('/form')).text()
    const token = await browser.token()
    expect(page).toContain(
      `<input type="hidden" name="_token" value="${token}" autocomplete="off">`,
    )
  })

  it('can be removed from the web group explicitly', async () => {
    const server = await serve({
      providers: [EncryptionServiceProvider, SessionServiceProvider],
      config: { app: { key: generateKey() }, session: { driver: 'memory' } },
      routes,
      middleware: (middleware) => middleware.web({ remove: [ValidateCsrfToken] }),
    })
    expect((await new Browser(server).post('/submit', {})).status).toBe(200)
  })
})

describe('redirects with flashed data', () => {
  it('sends a failed form back with the errors and the input, never the password', async () => {
    const browser = await app()
    const token = await browser.token()
    const response = await browser.post(
      '/register',
      { _token: token, email: 'not-an-email', password: 'short' },
      { referer: `${browser.server.url}/register` },
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(`${browser.server.url}/register`)
    const page = (await (await browser.request('/register')).json()) as RegisterPage
    expect(page.email).toBe('not-an-email')
    expect(page.password).toBeNull()
    expect(Object.keys(page.errors)).toEqual(['email', 'password'])
    // Flash data lasts one request.
    const next = (await (await browser.request('/register')).json()) as RegisterPage
    expect(next.email).toBeNull()
  })

  it('still answers JSON clients with 422', async () => {
    const browser = await app()
    const response = await browser.post(
      '/register',
      { _token: await browser.token(), email: 'x' },
      { accept: 'application/json' },
    )
    expect(response.status).toBe(422)
    const body = (await response.json()) as { errors: Record<string, string[]> }
    expect(body.errors.email).toBeDefined()
  })

  it('flashes values with with()', async () => {
    const browser = await app()
    const response = await browser.post('/save', { _token: await browser.token() })
    expect(response.status).toBe(302)
    expect(await (await browser.request('/saved')).json()).toEqual({ status: 'Profile updated!' })
    expect(await (await browser.request('/saved')).json()).toEqual({ status: null })
  })

  it('goes back to the last page of the session when there is no Referer', async () => {
    const browser = await app()
    await browser.request('/count')
    const response = await browser.request('/back')
    expect(response.headers.get('location')).toBe(`${browser.server.url}/count`)
  })
})

describe('outside the web group', () => {
  it('has no session (E_SESSION_NOT_STARTED)', async () => {
    const browser = await app()
    const response = await browser.request('/api/no-session', {
      headers: { accept: 'application/json' },
    })
    expect(response.status).toBe(500)
  })
})

// Phase 5's secure defaults checklist, end to end: the real playground app in production mode,
// with nothing turned on by hand. docs/guide/security.md lists each default with its tests.

import type { Application } from '@amphion/core'
import { DB, Migrator } from '@amphion/database'
import { generateKey } from '@amphion/encryption'
import { HttpServer } from '@amphion/http'
import { Vite } from '@amphion/vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let app: Application
let base: string
const saved = {
  APP_KEY: process.env.APP_KEY,
  APP_ENV: process.env.APP_ENV,
  APP_DEBUG: process.env.APP_DEBUG,
  DB_CONNECTION: process.env.DB_CONNECTION,
  DB_DATABASE: process.env.DB_DATABASE,
  SESSION_DRIVER: process.env.SESSION_DRIVER,
  INERTIA_SSR: process.env.INERTIA_SSR,
}

beforeAll(async () => {
  process.env.APP_KEY = generateKey()
  process.env.APP_ENV = 'production'
  // Debug asked for, but production must still hide details.
  process.env.APP_DEBUG = 'true'
  process.env.DB_CONNECTION = 'sqlite'
  process.env.DB_DATABASE = ':memory:'
  process.env.SESSION_DRIVER = 'database'
  // Pages render in the browser and without their scripts, so no Vite build is needed here
  // (tests/frontend.test.ts builds and checks them).
  process.env.INERTIA_SSR = 'false'
  app = (await import('#bootstrap/app.ts')).default
  await app.boot()
  app.make(Vite).withoutVite()
  await app.make(Migrator).run()
  const { default: User } = await import('#app/Models/User.ts')
  await User.forceCreate({
    name: '<script>alert("pwned")</script>',
    email: 'mallory@example.com',
    password: 'secret-password',
    email_verified_at: Temporal.Now.instant(),
  })
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${port}`
})

afterAll(async () => {
  await app.terminate()
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

/**
 * A browser: cookies, no automatic redirects, and the CSRF token from the XSRF-TOKEN cookie. A
 * `_token` field is sent as the X-XSRF-TOKEN header, as Inertia's client sends it.
 */
class Browser {
  readonly cookies = new Map<string, string>()
  readonly setCookies: string[] = []
  token = ''

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    const response = await fetch(base + path, { ...init, headers, redirect: 'manual' })
    for (const line of response.headers.getSetCookie()) {
      this.setCookies.push(line)
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      this.cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
    this.token = decodeURIComponent(this.cookies.get('XSRF-TOKEN') ?? '')
    return response
  }

  async post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    const { _token: token, ...rest } = fields
    return this.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(token === undefined ? {} : { 'x-xsrf-token': token }),
        ...headers,
      },
      body: new URLSearchParams(rest).toString(),
    })
  }
}

async function loggedIn(): Promise<Browser> {
  const browser = new Browser()
  await browser.request('/login')
  const response = await browser.post('/login', {
    _token: browser.token,
    email: 'mallory@example.com',
    password: 'secret-password',
  })
  expect(response.headers.get('location')).toMatch(/\/dashboard$/)
  return browser
}

describe('secure defaults (production)', () => {
  it('escapes what users typed in pages', async () => {
    const browser = await loggedIn()
    const page = await (await browser.request('/dashboard')).text()
    // The name is a prop in the page's JSON, with < escaped so it cannot end the script element;
    // React escapes it again when it renders.
    expect(page).not.toContain('<script>alert')
    expect(page).toContain('\\u003cscript>alert(\\"pwned\\")\\u003c/script>')
  })

  it('never shows password hashes or remember tokens in JSON', async () => {
    const { default: Post } = await import('#app/Models/Post.ts')
    const { default: User } = await import('#app/Models/User.ts')
    const user = await User.query().firstOrFail()
    await Post.create({ title: 'Hello', body: 'A post with an author.', user_id: user.id })
    const body = await (await fetch(`${base}/api/posts`)).text()
    expect(body).toContain('mallory@example.com')
    expect(body).not.toMatch(/password|remember_token|\$argon2id\$/)
  })

  it('stores passwords as argon2id hashes', async () => {
    const row = await DB.table('users').first()
    expect(String(row?.password)).toMatch(/^\$argon2id\$/)
  })

  it('refuses form posts without the CSRF token (419)', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const response = await browser.post('/login', {
      email: 'mallory@example.com',
      password: 'secret-password',
    })
    expect(response.status).toBe(419)
  })

  it('refuses form posts from another site, even with the token', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const response = await browser.post(
      '/login',
      { _token: browser.token, email: 'mallory@example.com', password: 'secret-password' },
      { 'sec-fetch-site': 'cross-site' },
    )
    expect(response.status).toBe(419)
  })

  it('sends the session cookie encrypted, HttpOnly, SameSite=Lax and Secure', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const session = browser.setCookies.find((line) => line.startsWith('playground_session='))
    expect(session).toMatch(/HttpOnly/i)
    expect(session).toMatch(/SameSite=Lax/i)
    expect(session).toMatch(/Secure/i)
    expect(browser.cookies.get('playground_session')).not.toMatch(/^[A-Za-z0-9_-]{40}$/)
  })

  it('gives the session a new id at login', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const before = browser.cookies.get('playground_session')
    await browser.post('/login', {
      _token: browser.token,
      email: 'mallory@example.com',
      password: 'secret-password',
    })
    expect(browser.cookies.get('playground_session')).not.toBe(before)
  })

  it('never redirects back to another site', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const response = await browser.post(
      '/login',
      { _token: browser.token, email: 'mallory@example.com', password: 'wrong' },
      { referer: 'https://evil.example/phish' },
    )
    expect(response.status).toBe(302)
    expect(new URL(response.headers.get('location') ?? '', base).host).toBe(new URL(base).host)
  })

  it('hides error details in production, even with APP_DEBUG on', async () => {
    const response = await fetch(`${base}/missing`, { headers: { accept: 'text/html' } })
    const page = await response.text()
    expect(response.status).toBe(404)
    expect(page).not.toMatch(/at .+\.ts:\d+|youch|node_modules/i)
  })

  it('keeps CORS closed: no origin is allowed', async () => {
    const response = await fetch(`${base}/api/posts`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    })
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('sends the security headers', async () => {
    const response = await fetch(`${base}/login`)
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin')
  })

  it('limits request bodies (413)', async () => {
    const response = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'x'.repeat(2 * 1024 * 1024) }),
    })
    expect(response.status).toBe(413)
  })

  it('throttles login attempts (429)', async () => {
    const browser = new Browser()
    await browser.request('/login')
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) {
      const response = await browser.post('/login', {
        _token: browser.token,
        email: 'Victim@Example.com',
        password: `guess-${i}`,
      })
      statuses.push(response.status)
    }
    expect(statuses.slice(0, 5).every((status) => status === 302)).toBe(true)
    expect(statuses[5]).toBe(429)
  })

  it('refuses to put reset links in the log in production', async () => {
    const browser = new Browser()
    await browser.request('/forgot-password')
    const response = await browser.post(
      '/forgot-password',
      { _token: browser.token, email: 'mallory@example.com' },
      { accept: 'application/json' },
    )
    // No mail yet (Phase 8): production refuses instead of logging a live token.
    expect(response.status).toBe(500)
  })
})

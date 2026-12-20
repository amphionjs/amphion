// Phase 5 exit criterion: the playground has full login, two-factor authentication and password
// reset. This drives the real app (bootstrap/app.ts) through its Inertia pages like a browser:
// forms with the CSRF token, cookies, redirects, and the props each page receives. Links that
// would be emailed are read from stderr. Phase 7 added the German pages.
/* biome-ignore-all lint/suspicious/noExplicitAny: page props are read from JSON */

import type { Application } from '@amphion/core'
import { Migrator } from '@amphion/database'
import { generateKey } from '@amphion/encryption'
import { HttpServer } from '@amphion/http'
import { Vite } from '@amphion/vite'
import { URI } from 'otpauth'
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest'
import { SoftAuthenticator } from '../../../packages/auth/test/soft-authenticator.ts'

let app: Application
let base: string
let logged: MockInstance<typeof console.error>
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
  process.env.APP_ENV = 'testing'
  // Debug on: the reset and verification links are written to stderr, where the test reads them.
  process.env.APP_DEBUG = 'true'
  process.env.DB_CONNECTION = 'sqlite'
  process.env.DB_DATABASE = ':memory:'
  process.env.SESSION_DRIVER = 'database'
  // The pages render in the browser, without their scripts: no Vite build needed here.
  process.env.INERTIA_SSR = 'false'
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  app = (await import('#bootstrap/app.ts')).default
  await app.boot()
  app.make(Vite).withoutVite()
  await app.make(Migrator).run()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${port}`
  // Emailed links and passkeys use app.url: the address this server listens on, whatever the
  // developer's .env says (APP_URL=http://localhost:3000 made every signed link invalid).
  app.config.set('app.url', base)
})

afterAll(async () => {
  await app.terminate()
  logged.mockRestore()
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

/** The last link written to stderr for a purpose (the playground has no mail yet). */
function lastLink(purpose: string): URL {
  const line = logged.mock.calls
    .map((call) => String(call[0]))
    .reverse()
    .find((text) => text.startsWith(`[auth] ${purpose} link`))
  if (line === undefined) throw new Error(`No ${purpose} link was written.`)
  return new URL(line.split(': ').at(-1) ?? '')
}

/** The page object of a response: from the JSON of an Inertia visit, or the HTML of a first one. */
async function pageOf(
  response: Response,
): Promise<{ component: string; props: Record<string, any> }> {
  const text = await response.clone().text()
  if (response.headers.get('x-inertia') === 'true') return JSON.parse(text)
  const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(text)?.[1]
  if (json === undefined) throw new Error(`No Inertia page in the response (${response.status}).`)
  return JSON.parse(json)
}

/**
 * A browser running Inertia's client: cookies, no automatic redirects, pages loaded as first
 * visits (HTML), forms sent as Inertia sends them (JSON, with the X-XSRF-TOKEN header copied from
 * the XSRF-TOKEN cookie).
 */
class Browser {
  readonly cookies = new Map<string, string>()
  readonly headers: Record<string, string>

  constructor(headers: Record<string, string> = {}) {
    this.headers = headers
  }

  get token(): string {
    return decodeURIComponent(this.cookies.get('XSRF-TOKEN') ?? '')
  }

  get(path: string): Promise<Response> {
    return this.#fetch(path, { headers: { accept: 'text/html' } })
  }

  /** The props of a page. */
  async props(path: string): Promise<Record<string, any>> {
    return (await pageOf(await this.get(path))).props
  }

  /** Loads the page with the form first (for its cookies), then submits it. */
  async submit(page: string, action: string, fields: Record<string, unknown>): Promise<Response> {
    await this.get(page)
    return this.#fetch(action, {
      method: 'POST',
      headers: {
        'x-inertia': 'true',
        'x-requested-with': 'XMLHttpRequest',
        accept: 'text/html, application/xhtml+xml',
        'content-type': 'application/json',
        'x-xsrf-token': this.token,
        referer: base + page,
      },
      body: JSON.stringify(fields),
    })
  }

  /** A JSON POST, as resources/js/passkeys.ts sends it. */
  async json(path: string, body: unknown = {}): Promise<Response> {
    return this.#fetch(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-xsrf-token': this.token,
      },
      body: JSON.stringify(body),
    })
  }

  async #fetch(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers({ ...this.headers, ...(init.headers as Record<string, string>) })
    headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    const response = await fetch(base + path, { ...init, headers, redirect: 'manual' })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      const value = pair.slice(index + 1)
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(pair.slice(0, index))
      else this.cookies.set(pair.slice(0, index), value)
    }
    return response
  }
}

const location = (response: Response) =>
  new URL(response.headers.get('location') ?? '', base).pathname

async function register(email: string): Promise<Browser> {
  const browser = new Browser()
  const response = await browser.submit('/register', '/register', {
    name: 'Ada',
    email,
    password: 'secret-password',
    password_confirmation: 'secret-password',
  })
  expect(location(response)).toBe('/dashboard')
  return browser
}

async function logIn(browser: Browser, email: string, password = 'secret-password') {
  return browser.submit('/login', '/login', { email, password })
}

describe('the playground auth pages', () => {
  it('registers, verifies the email, and reaches the dashboard', async () => {
    const browser = await register('ada@example.com')
    // Not verified yet: the dashboard sends users to the notice.
    expect(location(await browser.get('/dashboard'))).toBe('/email/verify')
    const link = lastLink('Email verification')
    expect(location(await browser.get(link.pathname + link.search))).toBe('/dashboard')
    const dashboard = await pageOf(await browser.get('/dashboard'))
    expect(dashboard.component).toBe('Dashboard')
    expect(dashboard.props.greeting).toBe('Hello, Ada. You are logged in.')
    expect(dashboard.props.auth).toEqual({ user: { name: 'Ada', email: 'ada@example.com' } })
  })

  it('logs out and back in, and refuses a wrong password', async () => {
    const browser = await register('grace@example.com')
    // Logging in gave the session a new CSRF token: take it from a page, as a browser would.
    await browser.submit('/email/verify', '/logout', {})
    expect(location(await browser.get('/dashboard'))).toBe('/login')
    const wrong = await logIn(browser, 'grace@example.com', 'nope')
    expect(location(wrong)).toBe('/login')
    const form = await browser.get('/login')
    expect((await pageOf(form)).props.errors).toEqual({
      email: 'These credentials do not match our records.',
    })
    // The form keeps what was typed in the browser; the server never echoes a password back.
    expect(await form.text()).not.toContain('nope')
    expect(location(await logIn(browser, 'grace@example.com'))).toBe('/dashboard')
  })

  it('resets a forgotten password through the emailed link', async () => {
    await register('alan@example.com')
    const visitor = new Browser()
    const sent = await visitor.submit('/forgot-password', '/forgot-password', {
      email: 'alan@example.com',
    })
    expect(location(sent)).toBe('/forgot-password')
    expect((await visitor.props('/forgot-password')).flash.status).toBe(
      'If that email has an account, we have sent it a password reset link.',
    )
    const link = lastLink('Password reset')
    const token = link.pathname.split('/').at(-1) ?? ''
    const reset = await visitor.submit(link.pathname + link.search, '/reset-password', {
      token,
      email: 'alan@example.com',
      password: 'brand-new-password',
      password_confirmation: 'brand-new-password',
    })
    expect(location(reset)).toBe('/login')
    expect((await visitor.props('/login')).flash.status).toBe('Your password has been reset.')
    expect(location(await logIn(visitor, 'alan@example.com', 'secret-password'))).toBe('/login')
    expect(location(await logIn(visitor, 'alan@example.com', 'brand-new-password'))).toBe(
      '/dashboard',
    )
  })

  it('turns on two-factor authentication and asks for a code at the next login', async () => {
    const browser = await register('barbara@example.com')
    const verify = lastLink('Email verification')
    await browser.get(verify.pathname + verify.search)

    // The security page asks for the password first.
    expect(location(await browser.get('/user/security'))).toBe('/confirm-password')
    const confirmed = await browser.submit('/confirm-password', '/confirm-password', {
      password: 'secret-password',
    })
    expect(location(confirmed)).toBe('/user/security')

    const enabled = (await pageOf(await browser.submit('/user/security', '/user/two-factor', {})))
      .props
    const otpauth = String(enabled.twoFactor.otpauthUrl)
    expect(otpauth).toMatch(/^otpauth:\/\/totp\//)
    const totp = URI.parse(otpauth)
    const recovery = String(enabled.recoveryCodes[0])
    expect(recovery).toMatch(/^[a-z0-9]{10}-[a-z0-9]{10}$/)
    const on = await browser.submit('/user/security', '/user/two-factor/confirm', {
      code: totp.generate(),
    })
    expect(location(on)).toBe('/user/security')
    expect((await browser.props('/user/security')).twoFactor.status).toBe(
      'On. 8 recovery codes left.',
    )

    // A new browser: the password alone is not enough.
    const phone = new Browser()
    expect(location(await logIn(phone, 'barbara@example.com'))).toBe('/two-factor-challenge')
    expect(location(await phone.get('/dashboard'))).toBe('/login')
    const wrong = await phone.submit('/two-factor-challenge', '/two-factor-challenge', {
      code: '000000',
    })
    expect(location(wrong)).toBe('/two-factor-challenge')
    const right = await phone.submit('/two-factor-challenge', '/two-factor-challenge', {
      code: totp.generate({ timestamp: Date.now() + 30_000 }),
    })
    expect(location(right)).toBe('/dashboard')

    // A recovery code works once.
    const laptop = new Browser()
    await logIn(laptop, 'barbara@example.com')
    const recovered = await laptop.submit('/two-factor-challenge', '/two-factor-challenge', {
      recovery_code: recovery,
    })
    expect(location(recovered)).toBe('/dashboard')
    const again = new Browser()
    await logIn(again, 'barbara@example.com')
    const reused = await again.submit('/two-factor-challenge', '/two-factor-challenge', {
      recovery_code: recovery,
    })
    expect(location(reused)).toBe('/two-factor-challenge')
  })

  it('adds a passkey and logs in with it', async () => {
    const browser = await register('hedy@example.com')
    const verify = lastLink('Email verification')
    await browser.get(verify.pathname + verify.search)
    await browser.submit('/confirm-password', '/confirm-password', { password: 'secret-password' })
    await browser.get('/user/security')

    const rpId = new URL(base).hostname
    const key = new SoftAuthenticator()
    const options = (await (await browser.json('/user/passkeys/options')).json()) as {
      challenge: string
    }
    const added = await browser.json('/user/passkeys', {
      name: 'Laptop',
      response: key.register(options, base, rpId),
    })
    expect(await added.json()).toEqual({ ok: true })
    expect((await browser.props('/user/security')).passkeys).toMatchObject([{ name: 'Laptop' }])

    const visitor = new Browser()
    await visitor.get('/login')
    const loginOptions = (await (await visitor.json('/passkeys/login/options')).json()) as {
      challenge: string
    }
    const loggedIn = await visitor.json('/passkeys/login', {
      response: key.authenticate(loginOptions, base, rpId),
    })
    expect(await loggedIn.json()).toEqual({ redirect: '/dashboard' })
    expect((await visitor.props('/dashboard')).greeting).toBe('Hello, Ada. You are logged in.')
  })

  it('serves its pages under the default policy: no inline script without the nonce', async () => {
    const response = await new Browser().get('/login')
    const policy = String(response.headers.get('content-security-policy'))
    expect(policy).toContain("default-src 'self'")
    expect(policy).not.toContain('unsafe-inline')
    const page = await response.text()
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1]
    for (const [tag] of page.matchAll(/<script\b[^>]*>/g)) {
      // The page object is data (type="application/json"), never run; any other script needs the nonce.
      if (!tag.includes('type="application/json"')) expect(tag).toContain(`nonce="${nonce}"`)
    }
    expect((await new Browser().get('/robots.txt')).status).toBe(200)
    expect((await new Browser().get('/.env')).status).toBe(404)
  })

  it('speaks German to browsers that ask for it, and switches language on request', async () => {
    const browser = new Browser({ 'accept-language': 'de-DE,de;q=0.9,en;q=0.5' })
    const login = await browser.get('/login')
    const props = (await pageOf(login)).props
    expect(await login.text()).toContain('<html lang="de">')
    expect(props.locale).toBe('de')
    expect(props.t.login.title).toBe('Anmelden')

    // Validation messages and field names come from lang/de/validation.json. (The reset form,
    // because the register form's rate limit is used up by the tests above.)
    const failed = await browser.submit('/reset-password/x', '/reset-password', {
      email: 'nope',
      password: 'short',
      password_confirmation: 'short',
    })
    expect(failed.status).toBe(302)
    expect((await browser.props('/reset-password/x')).errors).toEqual({
      token: 'Token muss ausgefüllt werden.',
      email: 'E-Mail-Adresse muss eine gültige E-Mail-Adresse sein.',
      password: 'Passwort muss mindestens 8 Zeichen lang sein.',
    })
    await browser.submit('/login', '/login', { email: 'nobody@example.com', password: 'nope' })
    expect((await browser.props('/login')).errors.email).toBe(
      'Diese Zugangsdaten stimmen nicht mit unseren Daten überein.',
    )

    // The switcher wins over the browser's language, for this visitor only.
    await browser.submit('/login', '/locale', { locale: 'en' })
    expect((await browser.props('/login')).t.login.title).toBe('Log in')
    expect((await new Browser({ 'accept-language': 'de' }).props('/login')).locale).toBe('de')
    const refused = await browser.submit('/login', '/locale', { locale: '../../etc' })
    expect(refused.status).toBe(302)
    expect((await browser.props('/login')).locale).toBe('en')
  })
})

import { DB } from '@amphion/database'
import { HashManager } from '@amphion/hash'
import { describe, expect, it } from 'vitest'
import { Browser } from '../../session/test/browser.ts'
import { Auth, type AuthEventName, AuthManager } from '../src/index.ts'
import { authApp, login, User } from './fixtures.ts'

const me = async (browser: Browser) =>
  (await (await browser.request('/me')).json()) as { id: number | null; viaRemember: boolean }

describe('the session guard', () => {
  it('logs in with valid credentials and gives the session a new id', async () => {
    const { browser, ada } = await authApp()
    await browser.token()
    const before = browser.cookies.get('amphion_session')
    const response = await login(browser)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/home')
    expect(browser.cookies.get('amphion_session')).not.toBe(before)
    expect((await me(browser)).id).toBe(ada.id)
  })

  it('refuses a wrong password and an unknown email', async () => {
    const { browser } = await authApp()
    expect((await login(browser, 'wrong-password')).status).toBe(422)
    const unknown = await browser.post('/login', {
      _token: await browser.token(),
      email: 'nobody@example.com',
      password: 'secret-password',
    })
    expect(unknown.status).toBe(422)
    expect((await me(browser)).id).toBeNull()
  })

  it('fires the auth events, never with the password', async () => {
    const { server, browser } = await authApp()
    const events: [AuthEventName, unknown][] = []
    const manager = server.app.make(AuthManager)
    for (const name of ['attempting', 'failed', 'validated', 'login', 'logout'] as const) {
      manager.on(name, (payload) => {
        events.push([name, payload])
      })
    }
    await login(browser, 'wrong-password')
    await login(browser)
    await browser.post('/logout', { _token: await browser.token() })
    expect(events.map(([name]) => name)).toEqual([
      'attempting',
      'failed',
      'attempting',
      'validated',
      'login',
      'logout',
    ])
    expect(JSON.stringify(events)).not.toContain('password')
  })

  it('logs out: the session is emptied and the remember token cycled', async () => {
    const { browser, ada } = await authApp()
    await login(browser, 'secret-password', true)
    const token = (await User.findOrFail(ada.id)).remember_token
    expect(token).toMatch(/^[A-Za-z0-9_-]{60}$/)
    const remembered = browser.cookies.get('remember_web')
    await browser.post('/logout', { _token: await browser.token() })
    expect((await me(browser)).id).toBeNull()
    expect(browser.cookies.has('remember_web')).toBe(false)
    expect((await User.findOrFail(ada.id)).remember_token).not.toBe(token)
    // A copy of the old cookie no longer logs anyone in.
    const thief = new Browser(browser.server)
    thief.cookies.set('remember_web', remembered ?? '')
    expect((await me(thief)).id).toBeNull()
  })

  it('logs back in with the "remember me" cookie once the session is gone', async () => {
    const { browser, ada } = await authApp()
    await login(browser, 'secret-password', true)
    const line = (await browser.request('/me')).headers.getSetCookie()
    expect(line.some((cookie) => cookie.startsWith('remember_web='))).toBe(false)
    browser.cookies.delete('amphion_session')
    const after = await me(browser)
    expect(after).toEqual({ id: ada.id, viaRemember: true })
    // And the session is restored for the next request.
    expect((await me(browser)).viaRemember).toBe(false)
  })

  it('ignores a tampered "remember me" cookie', async () => {
    const { browser } = await authApp()
    await login(browser, 'secret-password', true)
    browser.cookies.delete('amphion_session')
    const cookie = browser.cookies.get('remember_web') ?? ''
    browser.cookies.set('remember_web', `${cookie.slice(0, -4)}AAAA`)
    expect((await me(browser)).id).toBeNull()
  })

  it('ends other sessions when the password changes', async () => {
    const { browser, ada, server } = await authApp()
    await login(browser)
    const other = new Browser(server)
    await login(other)
    ada.password = 'a-new-password'
    await ada.save()
    expect((await me(browser)).id).toBeNull()
    expect((await me(other)).id).toBeNull()
  })

  it('logs out other devices, keeping this one', async () => {
    const { browser, server, ada } = await authApp()
    await login(browser, 'secret-password', true)
    const phone = new Browser(server)
    await login(phone, 'secret-password', true)
    const wrong = await browser.post('/logout-others', {
      _token: await browser.token(),
      password: 'nope',
    })
    expect(await wrong.json()).toEqual({ ok: false })
    const response = await browser.post('/logout-others', {
      _token: await browser.token(),
      password: 'secret-password',
    })
    expect(await response.json()).toEqual({ ok: true })
    expect((await me(browser)).id).toBe(ada.id)
    expect((await me(phone)).id).toBeNull()
    // Not even the phone's "remember me" cookie brings it back.
    phone.cookies.delete('amphion_session')
    expect((await me(phone)).id).toBeNull()
  })

  it('rehashes an outdated password hash at login', async () => {
    const { browser, ada, server } = await authApp()
    const bcrypt = await server.app.make(HashManager).driver('bcrypt').make('secret-password')
    await DB.table('users').where('id', ada.id).update({ password: bcrypt })
    expect((await login(browser)).status).toBe(302)
    expect((await User.findOrFail(ada.id)).password).toMatch(/^\$argon2id\$/)
  })

  it('records the user id in the database session driver', async () => {
    const { browser, ada } = await authApp({ session: { driver: 'database' } })
    await login(browser)
    await me(browser)
    const row = await DB.table('sessions').whereNotNull('user_id').first()
    expect(Number(row?.user_id)).toBe(ada.id)
  })
})

describe('the auth and guest middleware', () => {
  it('sends guests to the login page and back where they wanted to go', async () => {
    const { browser } = await authApp()
    const guest = await browser.request('/dashboard')
    expect(guest.status).toBe(302)
    expect(guest.headers.get('location')).toBe(`${browser.server.url}/login`)
    const response = await login(browser)
    expect(response.headers.get('location')).toBe(`${browser.server.url}/dashboard`)
    expect(await (await browser.request('/dashboard')).text()).toBe('dashboard')
  })

  it('answers JSON clients with 401', async () => {
    const { browser } = await authApp()
    const response = await browser.request('/dashboard', {
      headers: { accept: 'application/json' },
    })
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({
      message: 'Unauthenticated.',
      code: 'E_UNAUTHENTICATED',
    })
  })

  it('sends logged-in users away from guest pages', async () => {
    const { browser } = await authApp()
    expect((await browser.request('/login')).status).toBe(200)
    await login(browser)
    const response = await browser.request('/login')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/')
  })
})

describe('the Auth facade', () => {
  it('needs a request for the user, but not for setup', async () => {
    const { server } = await authApp()
    expect(Auth.on('login', () => {})).toBeTypeOf('function')
    expect(() => Auth.user()).toThrow(/E_AUTH_NOT_AVAILABLE|only available/)
    expect(server.app.make(AuthManager).getDefaultDriver()).toBe('web')
  })

  it('gives a session user every token ability (first-party requests)', async () => {
    const { browser } = await authApp()
    await login(browser)
    expect(await (await browser.request('/can-everything')).json()).toEqual({ can: true })
  })
})

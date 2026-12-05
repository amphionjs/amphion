import type { Application } from '@amphion/core'
import { DB } from '@amphion/database'
import { URI } from 'otpauth'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { Browser } from '../../session/test/browser.ts'
import { LinkDeliveryException, Passkey, PasswordStatus } from '../src/index.ts'
import { authApp, login, User } from './fixtures.ts'
import { SoftAuthenticator } from './soft-authenticator.ts'

// The auth flows: password reset, email verification, password confirmation, two-factor
// authentication and passkeys. Links go to stderr outside production, so the tests read them
// from console.error.

let logged: MockInstance<typeof console.error>

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  logged.mockRestore()
})

/** The last link written to stderr for a purpose. */
function lastLink(purpose: string): string {
  const line = logged.mock.calls
    .map((call) => String(call[0]))
    .reverse()
    .find((text) => text.startsWith(`[auth] ${purpose} link`))
  const url = line?.split(': ').at(-1)
  if (url === undefined) throw new Error(`No ${purpose} link was written.`)
  return url
}

const json = async (response: Response) => (await response.json()) as Record<string, unknown>

describe('password reset', () => {
  async function requestLink(browser: Browser, email = 'ada@example.com') {
    return json(await browser.post('/forgot-password', { _token: await browser.token(), email }))
  }

  it('sends a link with a token that resets the password once', async () => {
    const { browser, ada } = await authApp()
    expect(await requestLink(browser)).toEqual({ status: PasswordStatus.RESET_LINK_SENT })
    const link = new URL(lastLink('Password reset'))
    expect(link.pathname).toMatch(/^\/reset-password\/[0-9a-f]{64}$/)
    expect(link.searchParams.get('email')).toBe('ada@example.com')
    const token = link.pathname.split('/').at(-1) ?? ''

    // Only the token's hash is stored.
    const row = await DB.table('password_reset_tokens').first()
    expect(row?.token).not.toBe(token)

    const reset = (password: string, withToken = token) =>
      browser.token().then((_token) =>
        browser.post('/reset-password', {
          _token,
          email: 'ada@example.com',
          token: withToken,
          password,
        }),
      )
    expect(await json(await reset('new-password', 'f'.repeat(64)))).toEqual({
      status: PasswordStatus.INVALID_TOKEN,
    })
    expect(await json(await reset('new-password'))).toEqual({
      status: PasswordStatus.PASSWORD_RESET,
    })
    expect(await json(await reset('another-password'))).toEqual({
      status: PasswordStatus.INVALID_TOKEN,
    })
    expect((await login(browser, 'new-password')).status).toBe(302)
    expect((await User.findOrFail(ada.id)).password).toMatch(/^\$argon2id\$/)
  })

  it('throttles links, refuses unknown emails and expired tokens', async () => {
    const { browser } = await authApp()
    await requestLink(browser)
    expect(await requestLink(browser)).toEqual({ status: PasswordStatus.RESET_THROTTLED })
    expect(await requestLink(browser, 'nobody@example.com')).toEqual({
      status: PasswordStatus.INVALID_USER,
    })
    const token = new URL(lastLink('Password reset')).pathname.split('/').at(-1) ?? ''
    await DB.table('password_reset_tokens').update({ created_at: '2000-01-01 00:00:00' })
    const expired = await browser.post('/reset-password', {
      _token: await browser.token(),
      email: 'ada@example.com',
      token,
      password: 'new-password',
    })
    expect(await json(expired)).toEqual({ status: PasswordStatus.INVALID_TOKEN })
  })

  it('logs out other sessions once the password is reset', async () => {
    const { browser, server } = await authApp()
    const other = new Browser(server)
    await login(other)
    await requestLink(browser)
    const token = new URL(lastLink('Password reset')).pathname.split('/').at(-1) ?? ''
    await browser.post('/reset-password', {
      _token: await browser.token(),
      email: 'ada@example.com',
      token,
      password: 'new-password',
    })
    expect(await json(await other.request('/me'))).toMatchObject({ id: null })
  })

  it('never writes a reset link to the log in production', async () => {
    const { ada, server } = await authApp({ app: { url: 'https://app.example' } })
    const app = server.app as Application
    vi.spyOn(app, 'isProduction').mockReturnValue(true)
    await expect(ada.sendPasswordResetNotification('token')).rejects.toBeInstanceOf(
      LinkDeliveryException,
    )
  })
})

describe('email verification', () => {
  it('keeps unverified users out of verified routes until they click their signed link', async () => {
    const { browser, ada } = await authApp()
    await login(browser)
    const blocked = await browser.request('/verified-only')
    expect(blocked.status).toBe(302)
    expect(blocked.headers.get('location')).toBe(`${browser.server.url}/email/verify`)
    const jsonBlocked = await browser.request('/verified-only', {
      headers: { accept: 'application/json' },
    })
    expect(jsonBlocked.status).toBe(403)

    await browser.post('/email/verification-notification', { _token: await browser.token() })
    const link = new URL(lastLink('Email verification'))
    expect(link.pathname).toBe(`/email/verify/${ada.id}/${link.pathname.split('/').at(-1)}`)
    expect(link.searchParams.has('signature')).toBe(true)

    // A changed hash breaks the signature.
    const forged = new URL(link)
    forged.pathname = forged.pathname.replace(/[0-9a-f]{64}$/, 'f'.repeat(64))
    expect((await browser.request(forged.pathname + forged.search)).status).toBe(403)

    expect(await (await browser.request(link.pathname + link.search)).text()).toBe('verified')
    expect((await User.findOrFail(ada.id)).email_verified_at).not.toBeNull()
    expect(await (await browser.request('/verified-only')).text()).toBe('members')
  })

  it("refuses another user's verification link", async () => {
    const { browser, server } = await authApp()
    await User.create({ name: 'Bob', email: 'bob@example.com', password: 'secret-password' })
    await login(browser)
    await browser.post('/email/verification-notification', { _token: await browser.token() })
    const link = new URL(lastLink('Email verification'))
    const bob = new Browser(server)
    await bob.post('/login', {
      _token: await bob.token(),
      email: 'bob@example.com',
      password: 'secret-password',
    })
    expect((await bob.request(link.pathname + link.search)).status).toBe(403)
  })
})

describe('password confirmation', () => {
  it('asks for the password before sensitive pages, then trusts it for a while', async () => {
    const { browser } = await authApp()
    await login(browser)
    const asked = await browser.request('/sensitive')
    expect(asked.status).toBe(302)
    expect(asked.headers.get('location')).toBe(`${browser.server.url}/confirm-password`)
    const json423 = await browser.request('/sensitive', { headers: { accept: 'application/json' } })
    expect(json423.status).toBe(423)

    const wrong = await browser.post('/confirm-password', {
      _token: await browser.token(),
      password: 'wrong',
    })
    expect(wrong.status).toBe(422)
    const confirmed = await browser.post('/confirm-password', {
      _token: await browser.token(),
      password: 'secret-password',
    })
    expect(confirmed.headers.get('location')).toBe(`${browser.server.url}/sensitive`)
    expect(await (await browser.request('/sensitive')).text()).toBe('sensitive')
  })
})

describe('two-factor authentication', () => {
  async function enable(browser: Browser) {
    const enabled = (await json(
      await browser.post('/two-factor/enable', { _token: await browser.token() }),
    )) as { codes: string[]; url: string }
    const totp = URI.parse(enabled.url)
    return { codes: enabled.codes, totp }
  }

  /** A code for a later time step, so it is not the one already used. */
  const code = (totp: ReturnType<typeof URI.parse>, steps = 0) =>
    totp.generate({ timestamp: Date.now() + steps * 30_000 })

  it('is enabled with a confirmed code, then asked for at login', async () => {
    const { browser, ada, server } = await authApp()
    await login(browser)
    const { codes, totp } = await enable(browser)
    expect(codes).toHaveLength(8)
    expect(codes[0]).toMatch(/^[a-z0-9]{10}-[a-z0-9]{10}$/)
    // The secret is encrypted, the codes are hashed.
    const row = await DB.table('users').where('id', ada.id).first()
    expect(String(row?.two_factor_secret)).not.toContain(totp.secret.base32)
    expect(String(row?.two_factor_recovery_codes)).not.toContain(codes[0])

    expect(
      await json(
        await browser.post('/two-factor/confirm', {
          _token: await browser.token(),
          code: '000000',
        }),
      ),
    ).toEqual({ ok: false })
    expect(
      await json(
        await browser.post('/two-factor/confirm', {
          _token: await browser.token(),
          code: code(totp),
        }),
      ),
    ).toEqual({ ok: true })

    const phone = new Browser(server)
    const attempt = await phone.post('/login-2fa', {
      _token: await phone.token(),
      email: 'ada@example.com',
      password: 'secret-password',
    })
    expect(await json(attempt)).toEqual({ ok: false, challenged: true })
    expect(await json(await phone.request('/me'))).toMatchObject({ id: null })

    const challenge = (fields: Record<string, string>) =>
      phone.token().then((_token) => phone.post('/two-factor-challenge', { _token, ...fields }))
    expect(await json(await challenge({ code: '123456' }))).toEqual({ ok: false })
    expect(await json(await challenge({ code: code(totp, 1) }))).toEqual({ ok: true })
    expect(await json(await phone.request('/me'))).toMatchObject({ id: ada.id })
  })

  it('accepts a code only once', async () => {
    const { browser, ada } = await authApp()
    await login(browser)
    const { totp } = await enable(browser)
    const user = await User.findOrFail(ada.id)
    const now = code(totp)
    expect(await user.verifyTwoFactorCode(now)).toBe(true)
    expect(await user.verifyTwoFactorCode(now)).toBe(false)
  })

  it('accepts each recovery code once', async () => {
    const { browser, ada, server } = await authApp()
    await login(browser)
    const { codes, totp } = await enable(browser)
    await browser.post('/two-factor/confirm', { _token: await browser.token(), code: code(totp) })
    const recovery = codes[0] ?? ''

    const phone = new Browser(server)
    const challengeWith = async (recovery_code: string) => {
      await phone.post('/login-2fa', {
        _token: await phone.token(),
        email: 'ada@example.com',
        password: 'secret-password',
      })
      return json(
        await phone.post('/two-factor-challenge', { _token: await phone.token(), recovery_code }),
      )
    }
    expect(await challengeWith(recovery)).toEqual({ ok: true })
    expect((await User.findOrFail(ada.id)).recoveryCodesLeft()).toBe(7)
    await phone.post('/logout', { _token: await phone.token() })
    expect(await challengeWith(recovery)).toEqual({ ok: false })
  })

  it('needs a password first: a challenge cannot be started without one', async () => {
    const { browser } = await authApp()
    const response = await browser.post('/two-factor-challenge', {
      _token: await browser.token(),
      code: '123456',
    })
    expect(await json(response)).toEqual({ ok: false })
  })
})

describe('passkeys', () => {
  it('registers a passkey and logs in with it, without a password', async () => {
    const { browser, ada, server } = await authApp()
    const origin = server.url
    const rpId = new URL(origin).hostname
    const key = new SoftAuthenticator()

    await login(browser)
    const options = (await json(
      await browser.post('/passkeys/options', { _token: await browser.token() }),
    )) as { challenge: string; rp: { id: string } }
    expect(options.rp.id).toBe(rpId)
    const registered = await browser.request('/passkeys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': await browser.token() },
      body: JSON.stringify({ name: 'Test key', response: key.register(options, origin, rpId) }),
    })
    expect(registered.status).toBe(200)
    const stored = await Passkey.query().where('owner_id', ada.id).firstOrFail()
    expect(stored.owner_type).toBe('User')
    expect(stored.credential_id).toBe(key.id)

    const visitor = new Browser(server)
    const loginOptions = (await json(
      await visitor.post('/passkeys/login/options', { _token: await visitor.token() }),
    )) as { challenge: string }
    const response = await visitor.request('/passkeys/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': await visitor.token() },
      body: JSON.stringify({ response: key.authenticate(loginOptions, origin, rpId) }),
    })
    expect(await json(response)).toEqual({ id: ada.id })
    expect(await json(await visitor.request('/me'))).toMatchObject({ id: ada.id })
  })

  it("never logs in with another model's passkey", async () => {
    const { browser, server } = await authApp()
    const origin = server.url
    const rpId = new URL(origin).hostname
    const key = new SoftAuthenticator()
    await login(browser)
    const options = (await json(
      await browser.post('/passkeys/options', { _token: await browser.token() }),
    )) as { challenge: string }
    await browser.request('/passkeys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': await browser.token() },
      body: JSON.stringify({ response: key.register(options, origin, rpId) }),
    })
    // The same id, another model: as if an Admin #1 had registered it.
    await DB.table('passkeys').update({ owner_type: 'Admin' })
    const visitor = new Browser(server)
    const loginOptions = (await json(
      await visitor.post('/passkeys/login/options', { _token: await visitor.token() }),
    )) as { challenge: string }
    const response = await visitor.request('/passkeys/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-csrf-token': await visitor.token(),
      },
      body: JSON.stringify({ response: key.authenticate(loginOptions, origin, rpId) }),
    })
    expect(response.status).toBe(422)
    expect(await json(await visitor.request('/me'))).toMatchObject({ id: null })
  })

  it('refuses a replayed answer, another origin, a cloned key and no user verification', async () => {
    const { browser, server } = await authApp()
    const origin = server.url
    const rpId = new URL(origin).hostname
    const key = new SoftAuthenticator()
    await login(browser)
    const options = (await json(
      await browser.post('/passkeys/options', { _token: await browser.token() }),
    )) as { challenge: string }
    await browser.request('/passkeys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': await browser.token() },
      body: JSON.stringify({ response: key.register(options, origin, rpId) }),
    })

    const visitor = new Browser(server)
    const attempt = async (answer: (challenge: { challenge: string }) => unknown) => {
      const challenge = (await json(
        await visitor.post('/passkeys/login/options', { _token: await visitor.token() }),
      )) as { challenge: string }
      return visitor.request('/passkeys/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'x-csrf-token': await visitor.token(),
        },
        body: JSON.stringify({ response: answer(challenge) }),
      })
    }
    expect((await attempt((c) => key.authenticate(c, 'https://evil.example', rpId))).status).toBe(
      422,
    )
    let saved: unknown
    expect(
      (
        await attempt((c) => {
          saved = key.authenticate(c, origin, rpId)
          return saved
        })
      ).status,
    ).toBe(200)
    // The same answer again: its challenge was used.
    expect((await attempt(() => saved)).status).toBe(422)
    key.rewindCounter()
    expect((await attempt((c) => key.authenticate(c, origin, rpId))).status).toBe(422)
    key.verifyUser = false
    expect((await attempt((c) => key.authenticate(c, origin, rpId))).status).toBe(422)
  })
})

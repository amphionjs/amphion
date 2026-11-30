import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CookieTooLargeException, EncryptionNotRegisteredException, Route } from '../src/index.ts'
import { type ServeOptions, serve } from './helpers.ts'

const key = generateKey()

function withEncryption(options: ServeOptions): Promise<Awaited<ReturnType<typeof serve>>> {
  return serve({
    ...options,
    providers: [EncryptionServiceProvider],
    config: { ...options.config, app: { key, ...(options.config?.app as object) } },
  })
}

/** The `name=value` part of each Set-Cookie header. */
function cookiePairs(response: globalThis.Response): string[] {
  return response.headers.getSetCookie().map((header) => header.split(';')[0] as string)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('encrypted cookies', () => {
  it('encrypts values and reads them back', async () => {
    const { request } = await withEncryption({
      routes: () => {
        Route.get('/set', ({ response }) => response.cookie('cart', { items: [1, 2] }).send('ok'))
        Route.get('/get', ({ request }) => ({
          cart: request.cookie('cart') ?? null,
          all: request.cookies(),
        }))
      },
    })
    const set = await request('/set')
    const [pair] = cookiePairs(set)
    expect(pair).toMatch(/^cart=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+$/)
    expect(pair).not.toContain('items')

    const get = await request('/get', { headers: { cookie: `${pair}; _ga=GA1.2.3` } })
    expect(await get.json()).toEqual({ cart: { items: [1, 2] }, all: { cart: { items: [1, 2] } } })
  })

  it('returns the fallback for changed, renamed or unknown cookies', async () => {
    const { request } = await withEncryption({
      routes: () => {
        Route.get('/set', ({ response }) => response.cookie('role', 'user').send('ok'))
        Route.get('/get', ({ request }) => ({
          role: request.cookie('role', 'none'),
          admin: request.cookie('admin', 'none'),
        }))
      },
    })
    const pair = cookiePairs(await request('/set'))[0] as string
    const value = pair.slice('role='.length)
    const tampered = `${value.slice(0, -2)}${value.endsWith('A') ? 'BB' : 'AA'}`
    const read = async (cookie: string) =>
      (await (await request('/get', { headers: { cookie } })).json()) as object
    expect(await read(`role=${tampered}`)).toEqual({ role: 'none', admin: 'none' })
    // A valid value moved to another cookie name does not decrypt there.
    expect(await read(`admin=${value}`)).toEqual({ role: 'none', admin: 'none' })
    expect(await read('role=plain-text')).toEqual({ role: 'none', admin: 'none' })
    expect(await read(pair)).toEqual({ role: 'user', admin: 'none' })
  })

  it('stops decrypting a value once its maxAge has passed', async () => {
    const { request } = await withEncryption({
      routes: () => {
        Route.get('/set', ({ response }) =>
          response.cookie('remember', 1, { maxAge: '1h' }).send('ok'),
        )
        Route.get('/get', ({ request }) => ({ remember: request.cookie('remember') ?? null }))
      },
    })
    const set = await request('/set')
    expect(set.headers.getSetCookie()[0]).toContain('Max-Age=3600')
    const pair = cookiePairs(set)[0] as string
    expect(await (await request('/get', { headers: { cookie: pair } })).json()).toEqual({
      remember: 1,
    })
    vi.useFakeTimers({ now: Date.now() + 3_601_000, toFake: ['Date'] })
    expect(await (await request('/get', { headers: { cookie: pair } })).json()).toEqual({
      remember: null,
    })
  })

  it('explains that encrypted cookies need the encryption provider', async () => {
    const { request } = await serve({
      routes: () => Route.get('/set', ({ response }) => response.cookie('a', 1).send('ok')),
    })
    const response = await request('/set', { headers: { accept: 'application/json' } })
    expect(response.status).toBe(500)
    expect(new EncryptionNotRegisteredException().code).toBe('E_ENCRYPTION_NOT_REGISTERED')
  })
})

describe('cookie attributes', () => {
  it('defaults to HttpOnly, SameSite=Lax and Path=/, without Secure on local HTTP', async () => {
    const { request } = await withEncryption({
      environment: 'local',
      routes: () =>
        Route.get('/set', ({ response }) => response.plainCookie('theme', 'dark').send('ok')),
    })
    expect((await request('/set')).headers.getSetCookie()).toEqual([
      'theme=dark; Path=/; HttpOnly; SameSite=Lax',
    ])
  })

  it('adds Secure in production and for SameSite=None', async () => {
    const production = await withEncryption({
      environment: 'production',
      routes: () => Route.get('/set', ({ response }) => response.plainCookie('a', '1').send('ok')),
    })
    expect((await production.request('/set')).headers.getSetCookie()[0]).toContain('Secure')

    const none = await withEncryption({
      environment: 'local',
      routes: () =>
        Route.get('/set', ({ response }) =>
          response.plainCookie('a', '1', { sameSite: 'none' }).send('ok'),
        ),
    })
    const header = (await none.request('/set')).headers.getSetCookie()[0]
    expect(header).toContain('SameSite=None')
    expect(header).toContain('; Secure')
  })

  it('takes defaults from config/http.ts and options per cookie', async () => {
    const { request } = await withEncryption({
      config: { http: { cookies: { path: '/app', sameSite: 'strict', secure: true } } },
      routes: () =>
        Route.get('/set', ({ response }) =>
          response
            .plainCookie('a', '1')
            .plainCookie('b', 'x y', { httpOnly: false, domain: 'example.test', maxAge: 60_000 })
            .send('ok'),
        ),
    })
    expect((await request('/set')).headers.getSetCookie()).toEqual([
      'a=1; Path=/app; HttpOnly; Secure; SameSite=Strict',
      'b=x%20y; Max-Age=60; Domain=example.test; Path=/app; Secure; SameSite=Strict',
    ])
  })

  it('clears cookies and reads plain cookies', async () => {
    const { request } = await withEncryption({
      routes: () => {
        Route.get('/clear', ({ response }) => response.clearCookie('theme').send('ok'))
        Route.get('/plain', ({ request }) => ({ theme: request.plainCookie('theme', 'light') }))
      },
    })
    expect((await request('/clear')).headers.getSetCookie()[0]).toBe(
      'theme=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax',
    )
    expect(await (await request('/plain', { headers: { cookie: 'theme=x%20y' } })).json()).toEqual({
      theme: 'x y',
    })
    expect(await (await request('/plain')).json()).toEqual({ theme: 'light' })
  })

  it('refuses cookies larger than browsers accept', async () => {
    const { request } = await withEncryption({
      routes: () =>
        Route.get('/big', ({ response }) => response.cookie('big', 'x'.repeat(5000)).send('ok')),
    })
    const response = await request('/big', { headers: { accept: 'application/json' } })
    expect(response.status).toBe(500)
    expect(response.headers.getSetCookie()).toEqual([])
    expect(new CookieTooLargeException().code).toBe('E_COOKIE_TOO_LARGE')
  })

  it('keeps cookies set before an error', async () => {
    const { request } = await withEncryption({
      routes: () =>
        Route.get('/fail', ({ response }) => {
          response.plainCookie('seen', '1')
          throw new Error('after the cookie')
        }),
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await request('/fail')
    expect(response.status).toBe(500)
    expect(cookiePairs(response)).toEqual(['seen=1'])
  })
})

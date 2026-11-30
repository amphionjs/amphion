import type { ConfigPath } from '@amphion/core'
import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InvalidRouteException, InvalidSignatureException, Route, url } from '../src/index.ts'
import { serve } from './helpers.ts'

const routes = () => {
  Route.get('/unsubscribe/{user}', ({ params }) => `unsubscribed ${params.user}`)
    .name('unsubscribe')
    .middleware('signed')
  Route.get('/invite/{team}', ({ params }) => `joined ${params.team}`)
    .name('invite')
    .middleware('signed:relative')
  Route.get('/check/{id}', ({ request }) => ({
    absolute: request.hasValidSignature(),
    relative: request.hasValidSignature({ absolute: false }),
  })).name('check')
}

/** Boots a server whose `app.url` is its own address, so URLs made outside a request match it. */
async function boot(appConfig: Record<string, unknown> = {}) {
  const server = await serve({
    providers: [EncryptionServiceProvider],
    config: { app: { key: generateKey(), ...appConfig } },
    routes,
  })
  server.app.config.set('app.url' as ConfigPath, server.url as never)
  return server
}

afterEach(() => {
  vi.useRealTimers()
})

describe('signed URLs', () => {
  it('accepts a signed URL and refuses one with changed parameters', async () => {
    const { url: base } = await boot()
    const signed = url().signedRoute('unsubscribe', { user: 5, list: 'news' })
    expect(signed).toMatch(
      new RegExp(`^${base}/unsubscribe/5\\?list=news&signature=[A-Za-z0-9_-]{43}$`),
    )

    expect(await (await fetch(signed)).text()).toBe('unsubscribed 5')
    const changed = await fetch(signed.replace('/unsubscribe/5', '/unsubscribe/6'), {
      headers: { accept: 'application/json' },
    })
    expect(changed.status).toBe(403)
    expect(await changed.json()).toEqual({
      message: 'Invalid signature.',
      code: 'E_INVALID_SIGNATURE',
    })
    expect((await fetch(signed.replace('list=news', 'list=all'))).status).toBe(403)
    expect((await fetch(signed.replace(/signature=.*/, 'signature='))).status).toBe(403)
    expect((await fetch(signed.split('?')[0] as string)).status).toBe(403)
    expect(new InvalidSignatureException().status).toBe(403)
  })

  it('expires temporary signed URLs, and the expiry cannot be moved', async () => {
    await boot()
    const signed = url().temporarySignedRoute('unsubscribe', '1h', { user: 1 })
    expect(signed).toMatch(/\?expires=\d+&signature=/)
    expect((await fetch(signed)).status).toBe(200)

    const later = Math.floor(Date.now() / 1000) + 7200
    expect((await fetch(signed.replace(/expires=\d+/, `expires=${later}`))).status).toBe(403)

    vi.useFakeTimers({ now: Date.now() + 3_601_000, toFake: ['Date'] })
    expect((await fetch(signed)).status).toBe(403)
  })

  it('signs relative URLs that work on any host', async () => {
    const { raw, request } = await boot()
    const path = url().signedRoute('invite', { team: 'core' }, { absolute: false })
    expect(path).toMatch(/^\/invite\/core\?signature=/)
    expect(await (await request(path)).text()).toBe('joined core')
    expect((await raw(path, { headers: { host: 'other.example' } })).status).toBe(200)

    // An absolute signature includes the host, so it fails on another host.
    const absolute = url().signedRoute('check', { id: 1 })
    const pathOfAbsolute = absolute.slice(absolute.indexOf('/check'))
    const elsewhere = await raw(pathOfAbsolute, { headers: { host: 'other.example' } })
    expect(JSON.parse(elsewhere.body)).toEqual({ absolute: false, relative: false })
    expect(await (await fetch(absolute)).json()).toEqual({ absolute: true, relative: false })
  })

  it('refuses reserved parameter names and query parameters added later', async () => {
    await boot()
    expect(() => url().signedRoute('check', { id: 1, signature: 'x' })).toThrow(
      InvalidRouteException,
    )
    expect(() => url().signedRoute('check', { id: 1, expires: 1 })).toThrow('reserved')
    const signed = url().signedRoute('check', { id: 1 })
    expect(await (await fetch(`${signed}&utm_source=mail`)).json()).toMatchObject({
      absolute: false,
    })
  })
})

describe('key rotation', () => {
  it('accepts URLs signed with a key now in APP_PREVIOUS_KEYS', async () => {
    const oldKey = generateKey()
    await boot({ key: oldKey })
    const path = url().signedRoute('check', { id: 1 }, { absolute: false })

    const rotated = await boot({ key: generateKey(), previousKeys: [oldKey] })
    expect(await (await rotated.request(path)).json()).toMatchObject({ relative: true })

    const unrelated = await boot()
    expect(await (await unrelated.request(path)).json()).toMatchObject({ relative: false })
  })
})

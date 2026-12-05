import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import type { HttpContext, Router } from '@amphion/http'
import { SessionServiceProvider } from '@amphion/session'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serve } from '../../http/test/helpers.ts'
import { Browser } from '../../session/test/browser.ts'
import {
  InvalidSocialiteConfigException,
  isLoopback,
  Socialite,
  SocialiteManager,
  SocialiteServiceProvider,
} from '../src/index.ts'
import { type FakeProvider, startFakeProvider } from './fake-provider.ts'

let provider: FakeProvider

beforeAll(async () => {
  provider = await startFakeProvider()
})

afterAll(async () => {
  await provider.close()
})

function routes(router: Router): void {
  router.get('/auth/{driver}/redirect', ({ params }) => Socialite.driver(params.driver).redirect())
  router.get('/auth/{driver}/callback', async ({ params }) => {
    const user = await Socialite.driver(params.driver).user()
    return { user, token: user.token, scopes: user.approvedScopes }
  })
}

async function app() {
  const server = await serve({
    providers: [EncryptionServiceProvider, SessionServiceProvider, SocialiteServiceProvider],
    config: {
      app: { key: generateKey() },
      session: { driver: 'memory' },
      services: {
        oidc: {
          driver: 'oidc',
          issuer: provider.url,
          clientId: provider.clientId,
          clientSecret: provider.clientSecret,
          redirect: '/auth/oidc/callback',
        },
        github: {
          clientId: provider.clientId,
          clientSecret: provider.clientSecret,
          redirect: '/auth/github/callback',
          authorizeUrl: `${provider.url}/authorize`,
          tokenUrl: `${provider.url}/token`,
          apiUrl: provider.url,
        },
        incomplete: { driver: 'github', clientId: undefined, clientSecret: 'x', redirect: '/x' },
      },
    },
    routes,
  })
  return new Browser(server)
}

/** Follows the login to the provider and back; returns the callback URL in this app. */
async function authorize(browser: Browser, driver: string): Promise<URL> {
  const redirect = await browser.request(`/auth/${driver}/redirect`)
  expect(redirect.status).toBe(302)
  const authorizeUrl = new URL(redirect.headers.get('location') ?? '')
  expect(authorizeUrl.origin).toBe(provider.url)
  expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256')
  const back = await fetch(authorizeUrl, { redirect: 'manual' })
  return new URL(back.headers.get('location') ?? '')
}

describe('Socialite', () => {
  it('logs in with an OpenID Connect provider (PKCE, state and nonce)', async () => {
    const browser = await app()
    const callback = await authorize(browser, 'oidc')
    const response = await browser.request(callback.pathname + callback.search)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      user: {
        id: 'oidc-user-1',
        nickname: 'ada',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        emailVerified: true,
        avatar: 'https://example.com/ada.png',
      },
      token: 'access-token-1',
      scopes: ['openid', 'profile', 'email'],
    })
  })

  it('logs in with GitHub and reads the primary verified email', async () => {
    const browser = await app()
    const callback = await authorize(browser, 'github')
    const response = await browser.request(callback.pathname + callback.search)
    const { user } = (await response.json()) as { user: Record<string, unknown> }
    expect(user).toEqual({
      id: '42',
      nickname: 'ada-gh',
      name: 'Ada GitHub',
      email: 'ada@example.com',
      emailVerified: true,
      avatar: 'https://example.com/gh.png',
    })
  })

  it('refuses a callback with another state, a replayed callback and a foreign browser', async () => {
    const browser = await app()
    const callback = await authorize(browser, 'oidc')
    const forged = new URL(callback)
    forged.searchParams.set('state', 'forged')
    const json = { headers: { accept: 'application/json' } }
    const refused = await browser.request(forged.pathname + forged.search, json)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'E_SOCIALITE_INVALID_STATE' })
    // The state was used up by the refused attempt.
    expect((await browser.request(callback.pathname + callback.search, json)).status).toBe(400)

    // Another browser (an attacker) cannot complete someone else's login.
    const victim = await authorize(browser, 'oidc')
    const attacker = new Browser(browser.server)
    expect((await attacker.request(victim.pathname + victim.search, json)).status).toBe(400)
  })

  it('refuses an ID token with another nonce', async () => {
    const browser = await app()
    const callback = await authorize(browser, 'oidc')
    provider.forgeNonce = 'someone-elses-nonce'
    try {
      const response = await browser.request(callback.pathname + callback.search, {
        headers: { accept: 'application/json' },
      })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'E_SOCIALITE_FAILED' })
    } finally {
      provider.forgeNonce = undefined
    }
  })

  it('fails clearly for a provider that is missing or incomplete', async () => {
    const browser = await app()
    const json = { headers: { accept: 'application/json' } }
    expect((await browser.request('/auth/twitter/redirect', json)).status).toBe(500)
    expect((await browser.request('/auth/incomplete/redirect', json)).status).toBe(500)
    // A driver named like an Object.prototype member is an unknown driver, not a crash.
    const manager = new SocialiteManager({
      inherited: { driver: 'constructor', clientId: 'x', clientSecret: 'x', redirect: '/x' },
    })
    expect(() => manager.driver('inherited', {} as HttpContext)).toThrow(
      InvalidSocialiteConfigException,
    )
  })

  it('allows plain http for loopback providers only', () => {
    expect(isLoopback(new URL('http://127.0.0.1:8080'))).toBe(true)
    expect(isLoopback(new URL('http://localhost'))).toBe(true)
    expect(isLoopback(new URL('http://login.example.com'))).toBe(false)
  })
})

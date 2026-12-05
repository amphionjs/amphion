import { join } from 'node:path'
import { Application, Container } from '@amphion/core'
import { HashManager } from '@amphion/hash'
import { afterEach, describe, expect, it } from 'vitest'
import { Browser } from '../../session/test/browser.ts'
import { Auth, AuthManager, OrmUserProvider, type UserProvider } from '../src/index.ts'
import { Admin, authApp, authConfig, login, User } from './fixtures.ts'

// Regression tests for what the review of Phase 5 step B found.

afterEach(() => {
  Container.setInstance(undefined)
})

describe('review fixes', () => {
  it('throttle:60,1 counts logged-in users per user even before any auth middleware', async () => {
    const { browser, server } = await authApp()
    await User.create({ name: 'Bob', email: 'bob@example.com', password: 'secret-password' })
    await login(browser)
    const bob = new Browser(server)
    await bob.post('/login', {
      _token: await bob.token(),
      email: 'bob@example.com',
      password: 'secret-password',
    })
    // Both come from the same IP; each has their own counter.
    expect((await browser.request('/limited')).status).toBe(200)
    expect((await bob.request('/limited')).status).toBe(200)
    expect((await browser.request('/limited')).status).toBe(429)
  })

  it('has a default users provider (app/Models/User.ts), as in Laravel', async () => {
    const app = Application.configure({
      basePath: join(import.meta.dirname, 'fixtures/app'),
    }).create()
    app.instance(HashManager, new HashManager())
    const manager = new AuthManager(app, {})
    const provider = manager.createUserProvider('users')
    expect(provider).toBeInstanceOf(OrmUserProvider)
    expect(await (provider as OrmUserProvider).model()).toBe(User)
  })

  it("refuses another model's token with any user provider", async () => {
    const config = authConfig()
    config.guards = { ...config.guards, custom: { driver: 'token', provider: 'plain' } }
    config.providers = { ...config.providers, plain: { driver: 'plain' } }
    const { server, ada } = await authApp({ auth: config })
    // A provider that is not the orm one, and knows nothing about token types.
    Auth.provider(
      'plain',
      () => ({ retrieveById: (id: unknown) => User.find(id) }) as unknown as UserProvider,
    )
    await Admin.forceCreate({ id: ada.id, name: 'Root', email: 'root@example.com', password: 'x' })
    const admin = await Admin.findOrFail(ada.id)
    const { plainTextToken } = await admin.createToken('admin')
    const headers = { authorization: `Bearer ${plainTextToken}`, accept: 'application/json' }
    expect((await server.request('/api/custom', { headers })).status).toBe(401)
    const own = (await ada.createToken('ada')).plainTextToken
    const response = await server.request('/api/custom', {
      headers: { authorization: `Bearer ${own}` },
    })
    expect(await response.json()).toEqual({ id: ada.id })
  })

  it('does not trust a session that has no password fingerprint', async () => {
    const { browser, ada } = await authApp()
    await login(browser)
    expect((await (await browser.request('/me')).json()) as { id: number }).toMatchObject({
      id: ada.id,
    })
    await browser.request('/drop-fingerprint')
    expect(await (await browser.request('/me')).json()).toMatchObject({ id: null })
  })
})

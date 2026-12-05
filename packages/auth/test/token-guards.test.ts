import { createHmac } from 'node:crypto'
import { DB } from '@amphion/database'
import { describe, expect, it } from 'vitest'
import { InvalidAuthConfigException, PersonalAccessToken } from '../src/index.ts'
import { Admin, authApp, authConfig, JWT_SECRET, User } from './fixtures.ts'

type Server = Awaited<ReturnType<typeof authApp>>['server']

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify(body),
})

const bearer = (token: string): RequestInit => ({
  headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
})

async function issue(server: Server, abilities?: string[]): Promise<string> {
  const response = await server.request(
    '/api/tokens',
    json({ email: 'ada@example.com', password: 'secret-password', abilities }),
  )
  return ((await response.json()) as { token: string }).token
}

describe('the token guard (API tokens)', () => {
  it('authenticates with a token from createToken() and stores only its hash', async () => {
    const { server, ada } = await authApp()
    const token = await issue(server)
    expect(token).toMatch(/^\d+\|[A-Za-z0-9_-]{40}$/)
    const secret = token.split('|')[1] ?? ''
    const row = await DB.table('personal_access_tokens').first()
    expect(row?.token).not.toContain(secret)
    expect(String(row?.token)).toMatch(/^[0-9a-f]{64}$/)

    const response = await server.request('/api/me', bearer(token))
    expect(await response.json()).toEqual({ id: ada.id })
    expect((await PersonalAccessToken.findOrFail(Number(row?.id))).last_used_at).not.toBeNull()
    // Only `id|secret`: the bare secret is no token.
    expect((await server.request('/api/me', bearer(secret))).status).toBe(401)
  })

  it('refuses a wrong secret, a deleted token and an expired one', async () => {
    const { server, ada } = await authApp()
    const token = await issue(server)
    const [id, secret = ''] = token.split('|')
    const wrong = `${id}|${secret.slice(0, -1)}${secret.endsWith('A') ? 'B' : 'A'}`
    expect((await server.request('/api/me', bearer(wrong))).status).toBe(401)
    expect((await server.request('/api/me', bearer(`999|${secret}`))).status).toBe(401)
    expect((await server.request('/api/me', bearer('not-a-token'))).status).toBe(401)
    const none = await server.request('/api/me', { headers: { accept: 'application/json' } })
    expect(none.status).toBe(401)

    const expiring = await ada.createToken('short', ['*'], new Date(Date.now() - 1000))
    expect((await server.request('/api/me', bearer(expiring.plainTextToken))).status).toBe(401)

    await DB.table('personal_access_tokens').where('id', Number(id)).delete()
    expect((await server.request('/api/me', bearer(token))).status).toBe(401)
  })

  it('applies the configured expiration to every token', async () => {
    const config = authConfig()
    // created_at is stored to the second, so the window must be longer than one.
    config.guards = {
      ...config.guards,
      api: { driver: 'token', provider: 'users', expiration: 2000 },
    }
    const { server } = await authApp({ auth: config })
    const token = await issue(server)
    expect((await server.request('/api/me', bearer(token))).status).toBe(200)
    await new Promise((resolve) => setTimeout(resolve, 2100))
    expect((await server.request('/api/me', bearer(token))).status).toBe(401)
  })

  it('checks abilities with the abilities and ability middleware', async () => {
    const { server } = await authApp()
    const reader = await issue(server, ['posts:read'])
    expect((await server.request('/api/posts', bearer(reader))).status).toBe(200)
    const write = await server.request('/api/posts', { method: 'POST', ...bearer(reader) })
    expect(write.status).toBe(403)
    expect(await write.json()).toMatchObject({ code: 'E_MISSING_ABILITY' })
    expect((await server.request('/api/either', bearer(reader))).status).toBe(403)

    const writer = await issue(server, ['posts:read', 'posts:write'])
    expect((await server.request('/api/posts', { method: 'POST', ...bearer(writer) })).status).toBe(
      200,
    )
    expect((await server.request('/api/either', bearer(writer))).status).toBe(200)
    const everything = await issue(server)
    expect((await server.request('/api/either', bearer(everything))).status).toBe(200)
  })

  it("never lets one model's token authenticate as another model", async () => {
    const { server, ada } = await authApp()
    // An admin with the same id as Ada.
    await Admin.forceCreate({ id: ada.id, name: 'Root', email: 'root@example.com', password: 'x' })
    const token = await issue(server)
    expect((await server.request('/api/me', bearer(token))).status).toBe(200)
    expect((await server.request('/api/admin', bearer(token))).status).toBe(401)
  })
})

describe('the jwt guard', () => {
  async function jwt(server: Server, password = 'secret-password'): Promise<Response> {
    return server.request('/api/jwt', json({ email: 'ada@example.com', password }))
  }

  it('issues a token for valid credentials and authenticates with it', async () => {
    const { server, ada } = await authApp()
    expect((await jwt(server, 'wrong')).status).toBe(401)
    const { token } = (await (await jwt(server)).json()) as { token: string }
    expect(token.split('.')).toHaveLength(3)
    expect(await (await server.request('/api/jwt/me', bearer(token))).json()).toEqual({
      id: ada.id,
    })
  })

  it('refuses a changed token, an unsigned one and one signed with another secret', async () => {
    const { server, ada } = await authApp()
    const { token } = (await (await jwt(server)).json()) as { token: string }
    const [header, payload, signature = ''] = token.split('.')
    const tampered = `${header}.${payload}.${signature.slice(0, -2)}AA`
    expect((await server.request('/api/jwt/me', bearer(tampered))).status).toBe(401)

    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const claims = encode({ sub: String(ada.id), exp: Math.floor(Date.now() / 1000) + 600 })
    const none = `${encode({ alg: 'none', typ: 'JWT' })}.${claims}.`
    expect((await server.request('/api/jwt/me', bearer(none))).status).toBe(401)

    const otherHeader = encode({ alg: 'HS256', typ: 'JWT' })
    const forged = createHmac('sha256', 'another-secret-that-is-32-bytes-long!!')
      .update(`${otherHeader}.${claims}`)
      .digest('base64url')
    expect(
      (await server.request('/api/jwt/me', bearer(`${otherHeader}.${claims}.${forged}`))).status,
    ).toBe(401)
    // The same claims signed with the real secret are accepted.
    const real = createHmac('sha256', JWT_SECRET)
      .update(`${otherHeader}.${claims}`)
      .digest('base64url')
    expect(
      (await server.request('/api/jwt/me', bearer(`${otherHeader}.${claims}.${real}`))).status,
    ).toBe(200)
  })

  it('refuses an expired token', async () => {
    const config = authConfig()
    config.guards = {
      ...config.guards,
      jwt: { driver: 'jwt', provider: 'users', secret: JWT_SECRET, ttl: 10 },
    }
    const { server } = await authApp({ auth: config })
    const { token } = (await (await jwt(server)).json()) as { token: string }
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect((await server.request('/api/jwt/me', bearer(token))).status).toBe(401)
  })

  it('needs a secret of at least 32 bytes', async () => {
    const config = authConfig()
    config.guards = { ...config.guards, jwt: { driver: 'jwt', provider: 'users', secret: 'short' } }
    const { server } = await authApp({ auth: config })
    const response = await server.request('/api/jwt/me', bearer('x.y.z'))
    expect(response.status).toBe(500)
    expect(InvalidAuthConfigException.code).toBe('E_INVALID_AUTH_CONFIG')
  })
})

describe('User', () => {
  it('hides the password and the remember token from JSON', async () => {
    const { ada } = await authApp()
    const json = JSON.parse(JSON.stringify(await User.findOrFail(ada.id))) as Record<
      string,
      unknown
    >
    expect(json.password).toBeUndefined()
    expect(json.remember_token).toBeUndefined()
    expect(json.email).toBe('ada@example.com')
  })
})

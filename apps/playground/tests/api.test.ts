// Phase 2 exit criterion: a JSON CRUD API with validation, named routes and error pages. This
// boots the real playground app (bootstrap/app.ts) in production mode, so error responses are
// checked as users would see them. Since Phase 4 the posts are Post models in an in-memory
// SQLite database, migrated by the real migrations, and {post} is bound implicitly.

import type { Application } from '@amphion/core'
import { Migrator } from '@amphion/database'
import { generateKey } from '@amphion/encryption'
import { HttpServer, route } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let app: Application
let base: string
/** API tokens of two users, Ada and Bob. */
let ada: string
let bob: string
const saved = {
  APP_KEY: process.env.APP_KEY,
  APP_ENV: process.env.APP_ENV,
  DB_CONNECTION: process.env.DB_CONNECTION,
  DB_DATABASE: process.env.DB_DATABASE,
}

beforeAll(async () => {
  process.env.APP_KEY = generateKey()
  process.env.APP_ENV = 'production'
  process.env.DB_CONNECTION = 'sqlite'
  process.env.DB_DATABASE = ':memory:'
  app = (await import('#bootstrap/app.ts')).default
  await app.boot()
  await app.make(Migrator).run()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${port}`
  const { default: User } = await import('#app/Models/User.ts')
  for (const name of ['ada', 'bob']) {
    await User.create({ name, email: `${name}@example.com`, password: 'secret-password' })
  }
  ada = await token('ada')
  bob = await token('bob')
})

/** POST /api/tokens, as a client app would. */
async function token(name: string): Promise<string> {
  const response = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${name}@example.com`,
      password: 'secret-password',
      device_name: 'tests',
    }),
  })
  return ((await response.json()) as { token: string }).token
}

const as = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` })

afterAll(async () => {
  await app.terminate()
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

const api = (path: string, init: RequestInit & { json?: unknown } = {}) =>
  fetch(`${base}/api${path}`, {
    ...init,
    headers:
      init.json === undefined
        ? init.headers
        : { 'content-type': 'application/json', ...init.headers },
    body: init.json === undefined ? init.body : JSON.stringify(init.json),
  })

describe('posts API', () => {
  it('runs in production mode', () => {
    expect(app.isProduction()).toBe(true)
  })

  it('creates, lists, shows, updates and deletes posts', async () => {
    const created = await api('/posts', {
      method: 'POST',
      headers: as(ada),
      json: { title: '  First post  ', body: 'Hello from the playground.' },
    })
    expect(created.status).toBe(201)
    const { data: post } = (await created.json()) as { data: { id: number; title: string } }
    expect(post).toMatchObject({
      title: 'First post',
      body: 'Hello from the playground.',
      published: false,
    })
    expect(created.headers.get('location')).toBe(`/api/posts/${post.id}`)

    // A page of posts, in Laravel's paginator shape.
    expect(await (await api('/posts')).json()).toMatchObject({
      data: [
        expect.objectContaining({ id: post.id, author: expect.objectContaining({ name: 'ada' }) }),
      ],
      current_page: 1,
      total: 1,
      per_page: 15,
    })
    expect(await (await api(`/posts/${post.id}`)).json()).toEqual({
      data: expect.objectContaining({ id: post.id, comments: [] }),
    })

    const updated = await api(`/posts/${post.id}`, {
      method: 'PATCH',
      headers: as(ada),
      json: { published: true },
    })
    expect(await updated.json()).toEqual({
      data: expect.objectContaining({ id: post.id, title: 'First post', published: true }),
    })

    const deleted = await api(`/posts/${post.id}`, { method: 'DELETE', headers: as(ada) })
    expect(deleted.status).toBe(204)
    expect((await api(`/posts/${post.id}`)).status).toBe(404)
  })

  it('needs an API token to write, and only the author may change a post', async () => {
    const anonymous = await api('/posts', { method: 'POST', json: { title: 'Nope', body: 'x' } })
    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toEqual({
      message: 'Unauthenticated.',
      code: 'E_UNAUTHENTICATED',
    })

    const created = await api('/posts', {
      method: 'POST',
      headers: as(ada),
      json: { title: "Ada's post", body: 'Only Ada may change this.' },
    })
    const { data } = (await created.json()) as { data: { id: number; user_id: number } }
    const byBob = await api(`/posts/${data.id}`, {
      method: 'PATCH',
      headers: as(bob),
      json: { title: 'Taken over' },
    })
    expect(byBob.status).toBe(403)
    expect(await byBob.json()).toEqual({
      message: 'This action is unauthorized.',
      code: 'E_UNAUTHORIZED_ACTION',
    })
    expect((await api(`/posts/${data.id}`, { method: 'DELETE', headers: as(bob) })).status).toBe(
      403,
    )
    expect((await api(`/posts/${data.id}`, { method: 'DELETE', headers: as(ada) })).status).toBe(
      204,
    )
  })

  it('refuses wrong credentials and throttles token requests', async () => {
    // Changing the case of the email does not give a fresh counter.
    const spellings = ['eve@example.com', 'Eve@example.com', 'EVE@example.com']
    let tries = 0
    const attempt = () =>
      fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: spellings[tries++ % spellings.length],
          password: 'guess',
          device_name: 'x',
        }),
      })
    const statuses = []
    for (let i = 0; i < 6; i++) statuses.push((await attempt()).status)
    expect(statuses).toEqual([422, 422, 422, 422, 422, 429])
  })

  it("answers invalid input with 422 in Laravel's shape", async () => {
    const response = await api('/posts', {
      method: 'POST',
      headers: as(ada),
      json: { title: 'x', body: '' },
    })
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({
      message: 'The title field must have at least 3 characters (and 1 more error)',
      errors: {
        title: ['The title field must have at least 3 characters'],
        body: ['The body field must be defined'],
      },
    })
  })

  it('answers unknown posts and routes with a JSON 404, without internals', async () => {
    for (const path of ['/posts/999', '/posts/abc', '/nothing']) {
      const response = await api(path)
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ message: 'Not Found', code: 'E_ROUTE_NOT_FOUND' })
    }
    const wrongMethod = await api('/posts', { method: 'DELETE' })
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('GET, HEAD, POST')
  })

  it('answers broken JSON with 400 and an error code', async () => {
    const response = await api('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...as(ada) },
      body: '{"title":',
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      message: 'The JSON body is invalid.',
      code: 'E_INVALID_JSON',
    })
  })

  it('names its routes', () => {
    expect(route('posts.show', { post: 1 }, { absolute: false })).toBe('/api/posts/1')
    expect(route('posts.index', {}, { absolute: false })).toBe('/api/posts')
    expect(route('api.status')).toMatch(/\/api\/status$/)
  })

  it('serves browser pages with an HTML error page', async () => {
    const response = await fetch(`${base}/missing`, { headers: { accept: 'text/html' } })
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(await response.text()).toContain('404 Not Found')
  })
})

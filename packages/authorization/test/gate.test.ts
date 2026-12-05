import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuthServiceProvider, type AuthUser, type Guard } from '@amphion/auth'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { NotFoundHttpException, type Router } from '@amphion/http'
import { Model } from '@amphion/orm'
import { afterEach, describe, expect, it } from 'vitest'
import { serve } from '../../http/test/helpers.ts'
import {
  AccessGate,
  AuthorizationException,
  AuthorizationServiceProvider,
  AuthResponse,
  Gate,
} from '../src/index.ts'

class Post extends Model {
  static table = 'posts'
  declare id: number
  declare user_id: number
}

class Comment extends Model {
  static table = 'comments'
}

function user(id: number, admin = false): AuthUser {
  return {
    getAuthIdentifier: () => id,
    getAuthIdentifierName: () => 'id',
    getAuthPassword: () => '',
    getAuthPasswordName: () => 'password',
    getRememberToken: () => null,
    setRememberToken: () => {},
    getRememberTokenName: () => 'remember_token',
    admin,
  } as AuthUser
}

const post = (owner: number) => new Post().forceFill({ id: 1, user_id: owner })

class Audit {
  readonly log: string[] = []
}

class PostPolicy {
  static inject = [Audit] as const
  audit: Audit
  constructor(audit: Audit) {
    this.audit = audit
  }
  viewAny(): boolean {
    return true
  }
  create(_user: AuthUser, kind: string): boolean {
    return kind === 'draft'
  }
  update(u: AuthUser, p: Post): AuthResponse {
    this.audit.log.push(`update ${String(u.getAuthIdentifier())}`)
    return u.getAuthIdentifier() === p.user_id
      ? AuthResponse.allow()
      : AuthResponse.deny('You do not own this post.', 'E_NOT_OWNER')
  }
  delete(u: AuthUser, p: Post): AuthResponse | boolean {
    return u.getAuthIdentifier() === p.user_id ? true : AuthResponse.denyAsNotFound()
  }
}

function makeGate(): { app: Application; gate: AccessGate } {
  const app = Application.configure({ basePath: join(import.meta.dirname, 'fixtures/app') })
    .withProviders([AuthorizationServiceProvider])
    .create()
  return { app, gate: new AccessGate(app) }
}

afterEach(() => {
  Container.setInstance(undefined)
})

describe('gates', () => {
  it('allows and denies through defined abilities', async () => {
    const { gate } = makeGate()
    gate.define('edit-post', (u: AuthUser, p: Post) => u.getAuthIdentifier() === p.user_id)
    expect(await gate.forUser(user(1)).allows('edit-post', post(1))).toBe(true)
    expect(await gate.forUser(user(2)).denies('edit-post', post(1))).toBe(true)
    expect(await gate.forUser(user(1)).allows('undefined-ability')).toBe(false)
    expect(gate.has('edit-post')).toBe(true)
  })

  it('denies guests unless the ability allows them', async () => {
    const { gate } = makeGate()
    let called = false
    gate.define('members', () => {
      called = true
      return true
    })
    gate.define('public', () => true, { guests: true })
    expect(await gate.forUser(undefined).allows('members')).toBe(false)
    expect(called).toBe(false)
    expect(await gate.forUser(undefined).allows('public')).toBe(true)
  })

  it('throws with the message, status and code of the answer', async () => {
    const { gate } = makeGate()
    gate.define('pay', () => AuthResponse.denyWithStatus(402, undefined, 'E_PAYMENT_REQUIRED'))
    gate.define('owner', () => AuthResponse.deny('Only the owner may do this.'))
    const error = await gate
      .forUser(user(1))
      .authorize('owner')
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AuthorizationException)
    expect(error).toMatchObject({ status: 403, message: 'Only the owner may do this.' })
    await expect(gate.forUser(user(1)).authorize('pay')).rejects.toMatchObject({
      status: 402,
      code: 'E_PAYMENT_REQUIRED',
      message: 'Payment Required',
    })
    expect((await gate.forUser(user(1)).inspect('owner')).message).toBe(
      'Only the owner may do this.',
    )
  })

  it('runs before and after callbacks', async () => {
    const { gate } = makeGate()
    gate.define('delete-everything', () => false)
    gate.before((u) => ((u as AuthUser & { admin: boolean }).admin ? true : undefined))
    gate.after((_u, ability) => (ability === 'fallback' ? true : undefined))
    expect(await gate.forUser(user(1, true)).allows('delete-everything')).toBe(true)
    expect(await gate.forUser(user(1)).allows('delete-everything')).toBe(false)
    // An after callback decides only when nothing else answered.
    expect(await gate.forUser(user(1)).allows('fallback')).toBe(true)
  })

  it('checks several abilities', async () => {
    const { gate } = makeGate()
    gate.define('a', () => true)
    gate.define('b', () => false)
    const as = gate.forUser(user(1))
    expect(await as.check(['a', 'b'])).toBe(false)
    expect(await as.any(['a', 'b'])).toBe(true)
    expect(await as.none(['b'])).toBe(true)
  })
})

describe('policies', () => {
  it('are found by the model and built through the container', async () => {
    const { app, gate } = makeGate()
    gate.policy(Post, PostPolicy)
    expect(await gate.forUser(user(1)).allows('update', post(1))).toBe(true)
    const denied = await gate.forUser(user(2)).inspect('update', post(1))
    expect(denied.toJSON()).toEqual({
      allowed: false,
      message: 'You do not own this post.',
      code: 'E_NOT_OWNER',
    })
    expect(app.make(Audit).log).toEqual([])
    app.singleton(Audit)
    await gate.forUser(user(3)).allows('update', post(1))
    expect(app.make(Audit).log).toEqual(['update 3'])
  })

  it('takes a model class for abilities without an instance, and camel-cases names', async () => {
    const { gate } = makeGate()
    gate.policy(Post, PostPolicy)
    expect(await gate.forUser(user(1)).allows('create', Post, 'draft')).toBe(true)
    expect(await gate.forUser(user(1)).allows('create', Post, 'published')).toBe(false)
    expect(await gate.forUser(user(1)).allows('view-any', Post)).toBe(true)
  })

  it('can deny as a 404', async () => {
    const { gate } = makeGate()
    gate.policy(Post, PostPolicy)
    await expect(gate.forUser(user(2)).authorize('delete', post(1))).rejects.toBeInstanceOf(
      NotFoundHttpException,
    )
  })

  it('are found by convention in app/Policies, with guest methods listed', async () => {
    const { gate } = makeGate()
    const comment = new Comment().forceFill({ user_id: 5 })
    expect(await gate.forUser(user(5)).allows('delete', comment)).toBe(true)
    expect(await gate.forUser(user(6)).allows('delete', comment)).toBe(false)
    expect(await gate.forUser(undefined).allows('view', comment)).toBe(true)
    expect(await gate.forUser(undefined).allows('delete', comment)).toBe(false)
    expect(await gate.getPolicyFor(Post)).toBeUndefined()
  })
})

/** A guard that trusts an `x-user` header, for tests only. */
function headerGuard(name: string, ctx: { request: { header(name: string): string | undefined } }) {
  const id = Number(ctx.request.header('x-user'))
  const found = Number.isInteger(id) && id > 0 ? user(id) : undefined
  return {
    name,
    user: async () => found,
    id: async () => found?.getAuthIdentifier(),
    check: async () => found !== undefined,
    guest: async () => found === undefined,
    validate: async () => false,
    hasUser: () => found !== undefined,
    getUser: () => found,
    setUser() {
      return this
    },
  } as unknown as Guard<AuthUser>
}

describe('authorization over HTTP', () => {
  async function app() {
    return serve({
      providers: [AuthServiceProvider, AuthorizationServiceProvider],
      config: {
        auth: { defaults: { guard: 'header' }, guards: { header: { driver: 'header' } } },
      },
      routes: (router: Router) => {
        Gate.policy(Post, PostPolicy)
        router.bind('post', (value) => post(Number(value)))
        router.put('/posts/{post}', async (ctx) => {
          await ctx.authorize('update', ctx.params.post)
          return 'updated'
        })
        router.delete('/posts/{post}', () => 'deleted').middleware('can:update,post')
        router.post('/posts', () => 'created').can('create', Post, 'draft')
        router.post('/posts/published', () => 'created').can('create', Post, 'published')
      },
    }).then(async (server) => {
      const { Auth } = await import('@amphion/auth')
      Auth.extend('header', (name, _config, ctx) => headerGuard(name, ctx))
      return server
    })
  }

  const as = (id: number, method: string) => ({
    method,
    headers: { 'x-user': String(id), accept: 'application/json' },
  })

  it('authorizes in the route with ctx.authorize()', async () => {
    const server = await app()
    expect(await (await server.request('/posts/1', as(1, 'PUT'))).text()).toBe('updated')
    const denied = await server.request('/posts/1', as(2, 'PUT'))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({
      message: 'You do not own this post.',
      code: 'E_NOT_OWNER',
    })
  })

  it('authorizes with the can middleware, using the bound model', async () => {
    const server = await app()
    expect((await server.request('/posts/1', as(1, 'DELETE'))).status).toBe(200)
    expect((await server.request('/posts/1', as(2, 'DELETE'))).status).toBe(403)
  })

  it('authorizes with route.can() and a model class', async () => {
    const server = await app()
    expect((await server.request('/posts', as(1, 'POST'))).status).toBe(200)
    expect((await server.request('/posts/published', as(1, 'POST'))).status).toBe(403)
  })
})

describe('make:policy', () => {
  it('writes a policy, with resource methods for a model', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'amphion-policy-'))
    try {
      const app = Application.configure({ basePath: dir })
        .withProviders([AuthorizationServiceProvider])
        .create()
      expect((await Lyre.call(app, 'make:policy PostPolicy --model=Post')).exitCode).toBe(0)
      const source = readFileSync(join(dir, 'app/Policies/PostPolicy.ts'), 'utf8')
      expect(source).toContain('export default class PostPolicy')
      expect(source).toContain('update(user: User, post: Post): boolean')
      expect(source).toContain("import type Post from '#app/Models/Post.ts'")
      expect((await Lyre.call(app, 'make:policy Audit')).exitCode).toBe(0)
      expect(readFileSync(join(dir, 'app/Policies/AuditPolicy.ts'), 'utf8')).toContain(
        'export default class AuditPolicy',
      )
      expect((await Lyre.call(app, 'make:policy PostPolicy')).exitCode).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

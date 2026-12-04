import { describe, expect, it } from 'vitest'
import {
  DuplicateRouteException,
  type HttpContext,
  InvalidRouteException,
  Route,
  Router,
  RoutesCommittedException,
} from '../src/index.ts'
import { serve } from './helpers.ts'

describe('matching', () => {
  it('matches verbs and returns strings as HTML and objects as JSON', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/', () => 'Hello')
        Route.post('/items', () => ({ created: true }))
        Route.put('/items/{id}', ({ params }) => ({ put: params.id }))
        Route.patch('/items/{id}', ({ params }) => ({ patch: params.id }))
        Route.delete('/items/{id}', ({ params }) => ({ deleted: params.id }))
      },
    })
    const home = await request('/')
    expect(home.status).toBe(200)
    expect(home.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await home.text()).toBe('Hello')

    const created = await request('/items', { method: 'POST' })
    expect(created.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await created.json()).toEqual({ created: true })
    expect(await (await request('/items/7', { method: 'PUT' })).json()).toEqual({ put: '7' })
    expect(await (await request('/items/7', { method: 'PATCH' })).json()).toEqual({ patch: '7' })
    expect(await (await request('/items/7', { method: 'DELETE' })).json()).toEqual({ deleted: '7' })
  })

  it('answers HEAD for GET routes, without a body', async () => {
    const { request } = await serve({ routes: () => Route.get('/page', () => 'content') })
    const response = await request('/page', { method: 'HEAD' })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-length')).toBe('7')
    expect(await response.text()).toBe('')
  })

  it('gives 404 for unknown paths and 405 with Allow for the wrong method', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/things', () => 'list')
        Route.post('/things', () => 'create')
      },
    })
    const missing = await request('/nothing', { headers: { accept: 'application/json' } })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ message: 'Not Found', code: 'E_ROUTE_NOT_FOUND' })

    const wrong = await request('/things', {
      method: 'DELETE',
      headers: { accept: 'application/json' },
    })
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get('allow')).toBe('GET, HEAD, POST')
    expect(await wrong.json()).toMatchObject({ code: 'E_METHOD_NOT_ALLOWED' })
  })

  it('answers OPTIONS with the allowed methods', async () => {
    const { request } = await serve({ routes: () => Route.get('/things', () => 'list') })
    const response = await request('/things', { method: 'OPTIONS' })
    expect(response.status).toBe(204)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })

  it('ignores trailing and duplicate slashes, and decodes parameters', async () => {
    const { request } = await serve({
      routes: () => Route.get('/tags/{tag}', ({ params }) => ({ tag: params.tag })),
    })
    expect(await (await request('/tags/node/')).json()).toEqual({ tag: 'node' })
    expect(await (await request('//tags//node')).json()).toEqual({ tag: 'node' })
    expect(await (await request('/tags/caf%C3%A9')).json()).toEqual({ tag: 'café' })
    expect(await (await request('/tags/a%2Fb')).json()).toEqual({ tag: 'a/b' })
  })

  it('applies where constraints', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/users/{id}', ({ params }) => `id ${params.id}`).whereNumber('id')
        Route.get('/users/{name}/profile', ({ params }) => `name ${params.name}`).whereAlpha('name')
        Route.get('/orders/{uuid}', () => 'uuid').whereUuid('uuid')
        Route.get('/status/{state}', ({ params }) => params.state).whereIn('state', [
          'open',
          'closed',
        ])
        Route.get('/codes/{code}', () => 'code').where('code', '[A-Z]{3}')
      },
    })
    expect(await (await request('/users/42')).text()).toBe('id 42')
    expect((await request('/users/abc')).status).toBe(404)
    expect(await (await request('/users/ann/profile')).text()).toBe('name ann')
    expect((await request('/users/a1/profile')).status).toBe(404)
    expect((await request('/orders/123e4567-e89b-12d3-a456-426614174000')).status).toBe(200)
    expect((await request('/orders/not-a-uuid')).status).toBe(404)
    expect(await (await request('/status/open')).text()).toBe('open')
    expect((await request('/status/opened')).status).toBe(404)
    expect((await request('/codes/ABC')).status).toBe(200)
    expect((await request('/codes/ABCD')).status).toBe(404)
  })

  it('supports optional parameters and catch-all parameters', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/posts/{page?}', ({ params }) => ({ page: params.page ?? null }))
        Route.get('/docs/{path}', ({ params }) => ({ path: params.path })).where('path', '.*')
      },
    })
    expect(await (await request('/posts')).json()).toEqual({ page: null })
    expect(await (await request('/posts/3')).json()).toEqual({ page: '3' })
    expect(await (await request('/docs/guide/routing/basics')).json()).toEqual({
      path: 'guide/routing/basics',
    })
  })

  it('matches domain routes and passes domain parameters', async () => {
    const { raw } = await serve({
      routes: () => {
        Route.domain('{account}.example.test').group(() => {
          Route.get('/', ({ params }) => `account ${params.account}`)
        })
        Route.get('/', () => 'main')
      },
    })
    expect((await raw('/', { headers: { host: 'acme.example.test' } })).body).toBe('account acme')
    expect((await raw('/', { headers: { host: 'ACME.example.test:8080' } })).body).toBe(
      'account acme',
    )
    expect((await raw('/', { headers: { host: 'example.test' } })).body).toBe('main')
    expect((await raw('/', { headers: { host: 'a.b.example.test' } })).body).toBe('main')
  })

  it('runs the fallback route when nothing matches', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/', () => 'home')
        Route.fallback(({ response }) => response.status(404).send('custom 404'))
      },
    })
    const response = await request('/missing/page')
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('custom 404')
  })

  it('defines redirect routes', async () => {
    const { request } = await serve({
      routes: () => {
        Route.redirect('/old', '/new')
        Route.permanentRedirect('/older', '/new')
      },
    })
    const temporary = await request('/old', { redirect: 'manual' })
    expect(temporary.status).toBe(302)
    expect(temporary.headers.get('location')).toBe('/new')
    expect((await request('/older', { redirect: 'manual' })).status).toBe(301)
  })
})

describe('groups', () => {
  it('nests prefixes, name prefixes and middleware', async () => {
    const seen: string[] = []
    const { app, request } = await serve({
      routes: () => {
        Route.group({ prefix: '/admin', name: 'admin.', middleware: [tag('admin', seen)] }, () => {
          Route.group({ prefix: 'users', as: 'users.' }, () => {
            Route.get('/{id}', ({ params }) => `user ${params.id}`).name('show')
          })
        })
        Route.prefix('/api/v1')
          .name('v1.')
          .middleware(tag('v1', seen))
          .group(() => {
            Route.get('/ping', () => 'pong').name('ping')
          })
        Route.middleware(tag('single', seen))
          .get('/single', () => 'one')
          .name('single')
      },
    })
    expect(await (await request('/admin/users/5')).text()).toBe('user 5')
    expect(await (await request('/api/v1/ping')).text()).toBe('pong')
    expect(await (await request('/single')).text()).toBe('one')
    expect(seen).toEqual(['admin', 'v1', 'single'])

    const router = app.make(Router)
    expect(router.getByName('admin.users.show')?.uri).toBe('/admin/users/{id}')
    expect(router.getByName('v1.ping')?.uri).toBe('/api/v1/ping')
    expect(router.has('single')).toBe(true)
  })

  it('loads async route callbacks, such as imports of route files', async () => {
    const { request } = await serve({
      routes: async () => {
        await Promise.resolve()
        Route.get('/late', () => 'loaded')
      },
      api: () => {
        Route.get('/status', () => ({ ok: true }))
      },
    })
    expect(await (await request('/late')).text()).toBe('loaded')
    expect(await (await request('/api/status')).json()).toEqual({ ok: true })
  })
})

describe('controllers', () => {
  class Greeter {
    greet(name: string): string {
      return `Hello, ${name}`
    }
  }

  class UsersController {
    static inject = [Greeter] as const
    static methods = { store: [Greeter] } as const
    greeter: Greeter
    constructor(greeter: Greeter) {
      this.greeter = greeter
    }
    show({ params }: HttpContext) {
      return this.greeter.greet(params.id)
    }
    store({ request }: HttpContext, greeter: Greeter) {
      return { message: greeter.greet(String(request.input('name'))) }
    }
  }

  class ProfileController {
    async handle({ response }: HttpContext) {
      response.json({ single: true })
    }
  }

  it('resolves controllers per request and injects method dependencies', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/users/{id}', [UsersController, 'show'])
        Route.post('/users', [UsersController, 'store'])
        Route.get('/profile', ProfileController)
      },
    })
    expect(await (await request('/users/ann')).text()).toBe('Hello, ann')
    const created = await request('/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'bob' }),
    })
    expect(await created.json()).toEqual({ message: 'Hello, bob' })
    expect(await (await request('/profile')).json()).toEqual({ single: true })
  })

  it('type-checks controller method names', () => {
    const router = new Router(undefined as never, undefined as never)
    // @ts-expect-error: UsersController has no method "missing".
    expect(() => router.get('/x', [UsersController, 'missing'])).toThrow(InvalidRouteException)
  })

  it('rejects classes without handle() as single-action controllers', () => {
    const router = new Router(undefined as never, undefined as never)
    // @ts-expect-error: Greeter has no handle() method.
    expect(() => router.get('/x', Greeter)).toThrow('has no handle() method')
  })
})

describe('resources', () => {
  class PhotosController {
    index() {
      return 'index'
    }
    create() {
      return 'create'
    }
    store() {
      return 'store'
    }
    show({ params }: HttpContext) {
      return `show ${params.photo}`
    }
    edit({ params }: HttpContext) {
      return `edit ${params.photo}`
    }
    update({ params }: HttpContext) {
      return `update ${params.photo}`
    }
    destroy({ params }: HttpContext) {
      return `destroy ${params.photo}`
    }
  }

  it('creates the seven routes with Laravel names', async () => {
    const { app, request } = await serve({
      routes: () => Route.resource('photos', PhotosController),
    })
    expect(
      app
        .make(Router)
        .toJSON()
        .map((route) => [route.methods.join('|'), route.uri, route.name, route.action]),
    ).toEqual([
      ['GET', '/photos', 'photos.index', 'PhotosController@index'],
      ['GET', '/photos/create', 'photos.create', 'PhotosController@create'],
      ['POST', '/photos', 'photos.store', 'PhotosController@store'],
      ['GET', '/photos/{photo}', 'photos.show', 'PhotosController@show'],
      ['GET', '/photos/{photo}/edit', 'photos.edit', 'PhotosController@edit'],
      ['PUT|PATCH', '/photos/{photo}', 'photos.update', 'PhotosController@update'],
      ['DELETE', '/photos/{photo}', 'photos.destroy', 'PhotosController@destroy'],
    ])
    expect(await (await request('/photos/create')).text()).toBe('create')
    expect(await (await request('/photos/9')).text()).toBe('show 9')
    expect(await (await request('/photos/9', { method: 'PATCH' })).text()).toBe('update 9')
  })

  it('supports apiResource, only, except, names, parameters and nesting', async () => {
    const { app } = await serve({
      routes: () => {
        Route.apiResource('albums', PhotosController)
        Route.resource('photos', PhotosController)
          .only(['index', 'show'])
          .names({ index: 'gallery' })
        Route.resource('photos.comments', PhotosController).except(['create', 'edit'])
        Route.resource('user-settings', PhotosController).only(['show']).parameters({
          'user-settings': 'setting',
        })
        Route.name('admin.').group(() => {
          Route.resource('tags', PhotosController).only(['index']).names('labels')
        })
      },
    })
    const names = app
      .make(Router)
      .toJSON()
      .map((route) => `${route.name} ${route.uri}`)
    expect(names).toEqual([
      'albums.index /albums',
      'albums.store /albums',
      'albums.show /albums/{album}',
      'albums.update /albums/{album}',
      'albums.destroy /albums/{album}',
      'gallery /photos',
      'photos.show /photos/{photo}',
      'photos.comments.index /photos/{photo}/comments',
      'photos.comments.store /photos/{photo}/comments',
      'photos.comments.show /photos/{photo}/comments/{comment}',
      'photos.comments.update /photos/{photo}/comments/{comment}',
      'photos.comments.destroy /photos/{photo}/comments/{comment}',
      'user-settings.show /user-settings/{setting}',
      'admin.labels.index /tags',
    ])
  })

  it('explains which method a resource controller is missing', async () => {
    class ReadOnlyController {
      index() {}
    }
    await expect(
      serve({ routes: () => Route.resource('items', ReadOnlyController) }),
    ).rejects.toThrow(
      "ReadOnlyController has no create() method, which Route.resource('items') needs.",
    )
  })
})

describe('route model binding', () => {
  // biome-ignore lint/complexity/noStaticOnlyClass: stands in for an ORM model
  class Post {
    static records = new Map([
      ['1', { id: 1, slug: 'hello', title: 'Hello' }],
      ['2', { id: 2, slug: 'second', title: 'Second' }],
    ])
    static findOrFail(id: string) {
      return Post.records.get(id) ?? null
    }
    static resolveRouteBinding(value: string, field?: string) {
      for (const record of Post.records.values()) {
        if (String(record[(field ?? 'id') as 'id' | 'slug']) === value) return record
      }
      return undefined
    }
  }

  // biome-ignore lint/complexity/noStaticOnlyClass: stands in for an ORM model
  class Comment {
    static findOrFail(id: string) {
      return { id: Number(id) }
    }
  }

  it('binds models with Route.model() and custom keys', async () => {
    const { request } = await serve({
      routes: (router) => {
        router.model('post', Post)
        router.model('comment', Comment)
        Route.get('/posts/{post}', ({ params }) => params.post)
        Route.get('/by-slug/{post:slug}', ({ params }) => params.post)
        Route.get('/comments/{comment}', ({ params }) => params.comment)
      },
    })
    expect(await (await request('/posts/2')).json()).toEqual({
      id: 2,
      slug: 'second',
      title: 'Second',
    })
    expect(await (await request('/by-slug/hello')).json()).toMatchObject({ id: 1 })
    expect((await request('/posts/99')).status).toBe(404)
    expect(await (await request('/comments/5')).json()).toEqual({ id: 5 })
  })

  it('binds with a custom resolver after the route middleware ran', async () => {
    const order: string[] = []
    const { request } = await serve({
      routes: (router) => {
        router.bind('user', (value) => {
          order.push('bind')
          return value === 'ann' ? { name: 'Ann' } : null
        })
        Route.get('/users/{user}', ({ params }) => params.user).middleware(async (_ctx, next) => {
          order.push('middleware')
          await next()
        })
      },
    })
    expect(await (await request('/users/ann')).json()).toEqual({ name: 'Ann' })
    expect(order).toEqual(['middleware', 'bind'])
    expect((await request('/users/bob')).status).toBe(404)
  })
})

describe('definitions', () => {
  it('rejects duplicate routes and duplicate names', async () => {
    await expect(
      serve({
        routes: () => {
          Route.get('/same', () => 'a')
          Route.get('/same', () => 'b')
        },
      }),
    ).rejects.toThrow(DuplicateRouteException)
    await expect(
      serve({
        routes: () => {
          Route.get('/a', () => 'a').name('x')
          Route.get('/b', () => 'b').name('x')
        },
      }),
    ).rejects.toThrow('Two routes are named "x".')
  })

  it('refuses patterns that could take exponential time (ReDoS)', async () => {
    await expect(
      serve({ routes: () => Route.get('/x/{a}', () => '').where('a', '(a+)+') }),
    ).rejects.toThrow(InvalidRouteException)
  })

  it('rejects optional parameters before required segments', async () => {
    await expect(serve({ routes: () => Route.get('/a/{b?}/c', () => '') })).rejects.toThrow(
      InvalidRouteException,
    )
  })

  it('refuses new routes once the router has started', async () => {
    const { app } = await serve({ routes: () => Route.get('/', () => '') })
    expect(() => Route.get('/late', () => '')).toThrow(RoutesCommittedException)
    expect(() => app.make(Router).getRoutes()[0]?.name('late')).toThrow(RoutesCommittedException)
  })

  it('lists routes for route:list', async () => {
    class AuthMiddleware {
      handle(_ctx: HttpContext, next: () => Promise<void>) {
        return next()
      }
    }
    const { app } = await serve({
      middleware: (middleware) => middleware.alias({ auth: AuthMiddleware }),
      routes: () => {
        Route.get('/dashboard/{team}/{tab?}', () => '')
          .name('dashboard')
          .middleware('auth')
      },
    })
    expect(app.make(Router).toJSON()).toEqual([
      {
        methods: ['GET'],
        uri: '/dashboard/{team}/{tab?}',
        name: 'dashboard',
        action: 'Closure',
        middleware: ['web', 'auth'],
        domain: null,
        parameters: [
          { name: 'team', optional: false },
          { name: 'tab', optional: true },
        ],
      },
    ])
  })
})

function tag(name: string, seen: string[]) {
  return async (_ctx: HttpContext, next: () => Promise<void>) => {
    seen.push(name)
    await next()
  }
}

describe('implicit route model binding', () => {
  class Post {
    id = 0
    static rows = new Map([['1', { id: 1, title: 'Hello' }]])
    static resolveRouteBinding(value: string): unknown {
      return Post.rows.get(value)
    }
  }
  class PostsController {
    static methods = { show: [Post] } as const
    show(_ctx: HttpContext, post: { title?: string; id?: number }) {
      return { title: post.title ?? `bound ${post.id}` }
    }
    raw({ params }: HttpContext) {
      return { post: params.post }
    }
  }

  it('binds a parameter when the action lists the model in static methods', async () => {
    const { request, app } = await serve({
      routes: (router) => {
        router.implicitBinding((parameter) => (parameter === 'post' ? Post : undefined))
        router.get('/posts/{post}', [PostsController, 'show'])
        router.get('/raw/{post}', [PostsController, 'raw'])
        router.get('/closure/{post}', ({ params }) => ({ post: params.post }))
      },
    })
    expect(app.isBooted()).toBe(true)
    expect(await (await request('/posts/1')).json()).toEqual({ title: 'Hello' })
    expect((await request('/posts/2')).status).toBe(404)
    // Without the model in static methods (as without a type-hint in Laravel): the raw value.
    expect(await (await request('/raw/2')).json()).toEqual({ post: '2' })
    expect(await (await request('/closure/2')).json()).toEqual({ post: '2' })
  })

  it('hands an explicitly bound model to the action that lists it', async () => {
    const { request } = await serve({
      routes: (router) => {
        router.model('post', {
          resolveRouteBinding: (value: string) =>
            value === '1' ? Object.assign(new Post(), { id: 42 }) : undefined,
        })
        router.get('/posts/{post}', [PostsController, 'show'])
      },
    })
    // The bound instance arrives as the argument, not a new one built by the container.
    expect(await (await request('/posts/1')).json()).toEqual({ title: 'bound 42' })
    expect((await request('/posts/9')).status).toBe(404)
  })
})

# Routing

Routes live in `routes/web.ts` (pages for browsers) and `routes/api.ts` (JSON for API clients). They use the `Route` facade, with the same API as Laravel's router.

```ts
// routes/web.ts
import { Route } from '@amphion/http'

Route.get('/', () => 'Hello')
Route.get('/users/{id}', ({ params }) => ({ id: params.id }))
```

A handler gets the [`HttpContext`](./requests#the-http-context): `request`, `response`, `params` and more. What it returns becomes the response. A string is sent as HTML, and an object or array is sent as JSON. If it returns nothing, the [response object](./responses) is sent as you built it.

## Setting up routing

The routes are loaded through `withRouting()` in `bootstrap/app.ts`, as in Laravel 11. `HttpServiceProvider` must be in `bootstrap/providers.ts`.

```ts
// bootstrap/app.ts
import { Application } from '@amphion/core'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({
    web: () => import('#routes/web.ts'),
    api: () => import('#routes/api.ts'),
    health: '/up',
  })
  .create()
```

| Option | Meaning |
| --- | --- |
| `web` | Routes in the `web` middleware group |
| `api` | Routes in the `api` middleware group, under `apiPrefix` |
| `apiPrefix` | The prefix of the API routes. Default: `/api` |
| `health` | A path that answers `200 Application up` while the app runs, for load balancers and uptime checks |
| `then` | A function that receives the router after the route files are loaded, to add more routes in code |

Routes are compiled into a radix tree ([find-my-way](https://github.com/delvedor/find-my-way), the router behind Fastify) once the app has booted. After that the route list is fixed, and adding a route throws `E_ROUTES_COMMITTED`.

The `#routes/*` import needs an entry in the app's `package.json`: `"#routes/*": "./routes/*"`.

## Methods

```ts
Route.get(uri, action)
Route.post(uri, action)
Route.put(uri, action)
Route.patch(uri, action)
Route.delete(uri, action)
Route.options(uri, action)
Route.match(['GET', 'POST'], uri, action)
Route.any(uri, action)
```

`GET` routes also answer `HEAD`, without a body. A request with the wrong method gets `405 Method Not Allowed` with an `Allow` header. An `OPTIONS` request to a path that has routes gets `204` with `Allow`.

HTML forms can only send `GET` and `POST`. To reach a `PUT`, `PATCH` or `DELETE` route, add a `_method` field, or send the `X-HTTP-Method-Override` header:

```html
<form method="POST" action="/posts/1">
  <input type="hidden" name="_method" value="DELETE">
</form>
```

## Actions

An action is a function, a controller method, or a single-action controller:

```ts
import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'
import PublishPost from '#app/Http/Controllers/PublishPost.ts'

Route.get('/posts', ({ response }) => response.json([]))
Route.get('/posts/{post}', [PostsController, 'show'])
Route.post('/posts/{post}/publish', PublishPost)
```

The method name in `[PostsController, 'show']` is type-checked. See [controllers](./controllers).

## Parameters

Parameters go in braces and arrive in `ctx.params`, already URL-decoded:

```ts
Route.get('/posts/{post}/comments/{comment}', ({ params }) => {
  return `Post ${params.post}, comment ${params.comment}`
})
```

A `?` makes a parameter optional. Only the last segments of a path can be optional:

```ts
Route.get('/archive/{year?}', ({ params }) => params.year ?? 'all years')
```

### Constraints

```ts
Route.get('/users/{id}', handler).whereNumber('id')
Route.get('/users/{name}', handler).whereAlpha('name')
Route.get('/users/{slug}', handler).whereAlphaNumeric('slug')
Route.get('/orders/{order}', handler).whereUuid('order')
Route.get('/orders/{order}', handler).whereUlid('order')
Route.get('/posts/{status}', handler).whereIn('status', ['draft', 'published'])
Route.get('/codes/{code}', handler).where('code', '[A-Z]{3}')
```

A request whose parameter does not match gets a 404. Patterns are anchored, so do not add `^` or `$`. Patterns that could take exponential time (ReDoS) are refused when the routes are compiled.

The pattern `.*` lets the last parameter match slashes:

```ts
Route.get('/docs/{path}', ({ params }) => params.path).where('path', '.*')
// /docs/guide/routing → "guide/routing"
```

Trailing slashes and repeated slashes are ignored: `/posts/` and `//posts` both match `/posts`.

## Named routes

```ts
Route.get('/users/{id}/profile', handler).name('profile')
```

Use the name to make URLs and redirects, so paths can change without breaking links:

<!-- fragment -->
```ts
import { route } from '@amphion/http'

route('profile', { id: 1 }) // http://localhost/users/1/profile
response.redirect().route('profile', { id: 1 })
```

See [URL generation](./urls). Names must be unique: two routes with one name throw `E_DUPLICATE_ROUTE` at boot.

## Groups

Groups share a prefix, middleware, a name prefix, a domain or parameter patterns:

```ts
Route.group({ prefix: '/admin', middleware: ['auth'], name: 'admin.' }, () => {
  Route.get('/users', handler).name('users') // GET /admin/users, named admin.users
})
```

The same group, written fluently:

```ts
Route.prefix('/admin').middleware('auth').name('admin.').group(() => {
  Route.get('/users', handler).name('users')
})
```

Groups nest. Prefixes, middleware and name prefixes add up, and an inner domain replaces an outer one. Laravel's `as` key also works as the name prefix. The callback may be `async`.

### Domain routes

```ts
Route.domain('{account}.example.com').group(() => {
  Route.get('/', ({ params }) => `Account ${params.account}`)
})
```

Domain routes are checked before routes without a domain. Domain parameters arrive in `params` like path parameters. The match ignores case and the port.

## Resource controllers

`Route.resource()` creates the seven REST routes for a [resource controller](./controllers#resource-controllers):

```ts
Route.resource('photos', PhotosController)
```

| Method | URI | Action | Name |
| --- | --- | --- | --- |
| GET | `/photos` | index | photos.index |
| GET | `/photos/create` | create | photos.create |
| POST | `/photos` | store | photos.store |
| GET | `/photos/{photo}` | show | photos.show |
| GET | `/photos/{photo}/edit` | edit | photos.edit |
| PUT/PATCH | `/photos/{photo}` | update | photos.update |
| DELETE | `/photos/{photo}` | destroy | photos.destroy |

`Route.apiResource()` leaves out `create` and `edit`, which only show HTML forms. Both can be adjusted:

```ts
Route.resource('photos', PhotosController).only(['index', 'show'])
Route.resource('photos', PhotosController).except(['destroy'])
Route.resource('photos', PhotosController).names({ index: 'gallery' })
Route.resource('photos', PhotosController).names('pictures') // pictures.index, ...
Route.resource('photos', PhotosController).parameters({ photos: 'picture' }) // {picture}
Route.resource('photos', PhotosController).middleware('auth')
Route.resource('photos.comments', CommentsController) // /photos/{photo}/comments/{comment}
```

The parameter is the singular of the resource name (`photos` → `{photo}`). If the controller lacks a method that a route needs, boot fails with a message that names it.

## Route model binding

`Route.model()` replaces a parameter with a record. Call it in a route file or a provider's `boot()`:

```ts
import { Route } from '@amphion/http'
import Post from '#app/Models/Post.ts'

Route.model('post', Post)

Route.get('/posts/{post}', ({ params }) => params.post) // the Post, as JSON
Route.get('/posts/{post:slug}', ({ params }) => params.post) // looked up by slug
```

The class needs Laravel's `resolveRouteBinding(value, field)`, or `findOrFail(value)`. A custom key such as `{post:slug}` needs `resolveRouteBinding`. If nothing is found, the request gets a 404. For anything else, use a resolver:

```ts
Route.bind('user', async (value, ctx) => await Users.findByName(value))
```

Binding runs after the route's middleware, so authentication runs before the lookup. A guest gets a 401, never a 404 that reveals whether a record exists.

### Implicit binding

Laravel binds `{post}` to `Post` without `Route.model()`, when the action type-hints `Post $post`. Node cannot see types at runtime, so in Amphion a controller action lists the model in `static methods`, and receives the bound model as that argument:

```ts
import type { HttpContext } from '@amphion/http'
import Post from '#app/Models/Post.ts'

export default class PostsController {
  static methods = { show: [Post] } as const

  show(_ctx: HttpContext, post: Post) {
    return post
  }
}
```

The parameter is matched to the model by name (`{post}` → `Post`), among the models in `app/Models`; `OrmServiceProvider` sets this up. Closures, and actions that do not list the model, get the raw value. See [route model binding](./eloquent#route-model-binding) in the ORM guide.

## Redirect routes and the fallback route

```ts
Route.redirect('/here', '/there') // 302
Route.permanentRedirect('/here', '/there') // 301

Route.fallback(({ response }) => response.status(404).send('Nothing here.'))
```

The fallback route runs when no other route matches, instead of the default 404. It runs the middleware of the groups it is defined in.

## Listing routes

```bash
node lyre.ts route:list
```

```text
  GET        / ........................................ home › Closure
  GET        api/posts ............ posts.index › PostsController@index
  PUT|PATCH  api/posts/{post} .... posts.update › PostsController@update
```

- **Filtering.** `--method=post`, `--name=posts` and `--path=api` narrow the list.
- **Middleware.** `-v` shows each route's middleware.
- **JSON.** `--json` prints `router.toJSON()`, which returns every route with its methods, URI, name, action, middleware, domain and parameters:

<!-- fragment -->
```ts
import { Router } from '@amphion/http'

app.make(Router).toJSON()
// [{ methods: ['GET'], uri: '/posts/{post}', name: 'posts.show',
//    action: 'PostsController@show', middleware: ['web'], domain: null,
//    parameters: [{ name: 'post', optional: false }] }]
```

The route class itself is exported as `RouteDefinition`, because `Route` is the facade.

## Errors

| Code | Meaning |
| --- | --- |
| `E_ROUTE_NOT_FOUND` | 404: no route matches the request |
| `E_METHOD_NOT_ALLOWED` | 405: a route matches the path, but not the method |
| `E_INVALID_ROUTE` | A route definition is invalid, such as an optional parameter in the middle of a path, or a controller method that does not exist |
| `E_DUPLICATE_ROUTE` | Two routes answer the same method and path, or two routes share a name |
| `E_ROUTES_COMMITTED` | A route was added or changed after the app booted |
| `E_HTTP_NOT_REGISTERED` | `Route`, `route()` or `url()` was used without `HttpServiceProvider` |

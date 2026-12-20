# Middleware

Middleware run around your routes. Each one can act on the request, pass it on with `await next()`, and then change the response on the way out.

```ts
// app/Http/Middleware/EnsureUserIsAdmin.ts
import type { HttpContext, NextFn } from '@amphion/http'

export default class EnsureUserIsAdmin {
  async handle({ request, response }: HttpContext, next: NextFn) {
    if (request.header('x-role') !== 'admin') {
      response.status(403).send('Forbidden')
      return // the route never runs
    }
    await next()
    response.header('x-checked', 'admin')
  }
}
```

A middleware class is resolved from the container for each request, so it can inject services with `static inject`. A middleware can also be a function, `(ctx, next) => ...`.

`next()` resolves once every inner layer has finished. If an inner layer throws, the error is rendered into the response right there. `await next()` does not throw, and every outer middleware still runs its "after" part, for example to add headers to the error page. Calling `next()` twice is an error.

## Registering middleware

Configure middleware with `withMiddleware()` in `bootstrap/app.ts`, as in Laravel 11:

```ts
// bootstrap/app.ts
import { Application } from '@amphion/core'
import EnsureUserIsAdmin from '#app/Http/Middleware/EnsureUserIsAdmin.ts'
import LogRequests from '#app/Http/Middleware/LogRequests.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({ web: () => import('#routes/web.ts') })
  .withMiddleware((middleware) => {
    middleware.append(LogRequests)
    middleware.alias({ admin: EnsureUserIsAdmin })
  })
  .create()
```

### Global middleware

Global middleware runs on every request, before routing, so it also runs for requests that end in a 404. `@amphion/http` starts the list with `HandleCors`, `SecurityHeaders` ([CORS and security headers](./security-headers)) and `ServeStaticFiles` (the files in `public/`, see [Vite](./vite#files-in-public)).

```ts
middleware.append(LogRequests) // runs last of the global middleware
middleware.prepend(LogRequests) // runs first
middleware.remove(LogRequests)
```

### Groups

Routes from `routes/web.ts` run the `web` group, and routes from `routes/api.ts` run the `api` group. Both start empty. Packages add to them: [`@amphion/session`](./session) puts `StartSession` and [`ValidateCsrfToken`](./csrf) at the start of `web`.

The app's `withMiddleware()` runs after every provider's `register()` and before any `boot()`, so it can change or remove what a package added, as in Laravel.

```ts
middleware.web({ append: [ShareMenu], prepend: [StartTimer], remove: [Unwanted] })
middleware.api({ append: [CountApiCalls] })
middleware.group('admin-area', ['auth', EnsureUserIsAdmin])
middleware.appendToGroup('admin-area', AuditLog)
```

A group name can be used anywhere a middleware can: `.middleware('admin-area')`.

### Built-in aliases

| Alias | Middleware | From |
| --- | --- | --- |
| `signed` | Needs a valid [signed URL](./urls#signed-urls) | `@amphion/http` |
| `throttle` | [Rate limiting](./rate-limiting): `throttle:60,1` or `throttle:<limiter>` | `@amphion/http` |
| `auth`, `guest` | [Authentication](./authentication#protecting-routes): `auth`, `auth:api` | `@amphion/auth` |
| `abilities`, `ability` | [API token abilities](./api-tokens#abilities) | `@amphion/auth` |
| `can` | [Authorization](./authorization#in-routes-and-controllers): `can:update,post` | `@amphion/authorization` |

### Aliases and parameters

An alias gives a middleware a short name. Routes can then pass it parameters after a colon, separated by commas. They arrive after `next`:

```ts
middleware.alias({ role: EnsureRole })
```

```ts
Route.get('/reports', handler).middleware('role:admin,editor')
```

```ts
export default class EnsureRole {
  async handle({ request, response }: HttpContext, next: NextFn, ...roles: string[]) {
    if (!roles.includes(String(request.header('x-role')))) {
      response.status(403).send('Forbidden')
      return
    }
    await next()
  }
}
```

## Assigning middleware to routes

```ts
Route.get('/profile', handler).middleware('auth')
Route.get('/settings', handler).middleware(['auth', EnsureUserIsAdmin])

Route.group({ middleware: ['auth'] }, () => {
  Route.get('/dashboard', handler)
  Route.get('/public-stats', handler).withoutMiddleware('auth')
})
```

A route runs its groups' middleware first, then its own. The same middleware with the same parameters runs once, even if it is listed twice. `withoutMiddleware()` skips middleware from the route's groups.

## Terminable middleware

A `terminate(ctx)` method runs after the response has been sent. Use it for work the client should not wait for:

```ts
export default class RecordTiming {
  started = 0

  async handle(_ctx: HttpContext, next: NextFn) {
    this.started = performance.now()
    await next()
  }

  terminate(ctx: HttpContext) {
    console.log(`${ctx.request.method()} ${ctx.request.path()} took ${performance.now() - this.started} ms`)
  }
}
```

`terminate()` runs on the same instance that handled the request.

## Errors

| Code | Meaning |
| --- | --- |
| `E_MIDDLEWARE_NOT_FOUND` | A middleware name is neither an alias nor a group, or a group includes itself |

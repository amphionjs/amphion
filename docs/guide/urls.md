# URL generation

## URLs to named routes

`route()` makes the URL of a [named route](./routing#named-routes), like Laravel's helper:

```ts
import { route } from '@amphion/http'

route('posts.index') // http://localhost/posts
route('posts.show', { post: 1 }) // http://localhost/posts/1
route('posts.show', 1) // one parameter can be passed alone
route('comments.show', [1, 2]) // a list fills the parameters in order
route('posts.index', { page: 2 }) // extra keys become the query string: /posts?page=2
route('posts.show', { post: 1 }, { absolute: false }) // /posts/1
```

- **Parameter values.** They are URL-encoded. An object with `getRouteKey()`, such as a model, gives its key. With a custom key (`{post:slug}`), the object's `slug` is used.
- **Missing parameters.** An optional parameter that is missing is left out. A required one throws `E_MISSING_ROUTE_PARAMETER`, and the message names the route and the parameter.
- **Unknown names.** A name no route has throws `E_ROUTE_NOT_DEFINED`.
- **Domain routes.** URLs to them include the domain.

## URLs to paths

`url()` with a path makes an absolute URL in your app. Without arguments it returns the `UrlGenerator`:

```ts
import { url } from '@amphion/http'

url('/about') // http://localhost/about
url('/search', { q: 'node' }) // http://localhost/search?q=node
url().current() // the current URL without the query string
url().full() // the current URL with the query string
url().previous() // the Referer, else the session's last page (or url().previous('/home'))
url().root() // http://localhost
```

::: info Different from Laravel
Laravel also has a `URL` facade. Amphion has only the `url()` helper, because a `URL` import would hide the global `URL` class in every file that uses it.
:::

## Signed URLs

A signed URL carries a signature of its own path and query. Nobody can change a parameter without breaking it, so it can carry an id safely, as in an unsubscribe or invitation link:

```ts
import { url } from '@amphion/http'

url().signedRoute('unsubscribe', { user: 1 })
// https://example.com/unsubscribe/1?signature=…

url().temporarySignedRoute('unsubscribe', '7d', { user: 1 })
// …?expires=1767225600&signature=… (stops working after 7 days)

url().signedRoute('invite', { team: 'core' }, { absolute: false }) // signs only the path and query
```

Protect the route with the `signed` middleware, which refuses a missing, wrong or expired signature with `403 E_INVALID_SIGNATURE`:

```ts
Route.get('/unsubscribe/{user}', handler).name('unsubscribe').middleware('signed')
Route.get('/invite/{team}', handler).name('invite').middleware('signed:relative') // for absolute: false
```

Or check the signature yourself:

```ts
if (!request.hasValidSignature()) abort(403)
request.hasValidSignature({ absolute: false })
request.hasValidSignature({ ignoreQuery: ['utm_source'] }) // parameters added after signing
```

- **How it is signed.** The signature is an HMAC-SHA256 of the URL with a key derived from `APP_KEY`, checked in constant time. URLs signed with a key in `APP_PREVIOUS_KEYS` keep working after a key rotation.
- **Expiry.** The `expires` time is part of what is signed, so it cannot be moved.
- **Reserved names.** `signature` and `expires` cannot be route parameters.
- **Setup.** Signed URLs need `EncryptionServiceProvider` ([encryption](./encryption)).
- **The host.** An absolute signature includes the host, so the URL must be checked on the same host it was made for. Behind a proxy, set [`trustProxy`](./requests#client-address-and-proxies). Outside a request, set `app.url`. Use `absolute: false` when the host can differ.

## Which host?

Inside a request, absolute URLs use the request's scheme and host. Behind a proxy that depends on [`trustProxy`](./requests#client-address-and-proxies). Outside a request, for example in a queued job, they use the `app.url` config value, or `http://localhost` when it is not set:

```ts
// config/app.ts
import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  url: env.get('APP_URL'),
})
```

## Typed route names

`RouteRegistry` lists route names and their parameters. While it is empty, any name is accepted. Fill it from your routes with:

```bash
node lyre.ts route:types
```

It writes `types/routes.ts`. Commit the file and run the command again after changing routes; `node lyre.ts serve` also runs it on start.

```ts
// types/routes.ts (generated)
import type { TypedRouteParameters as Params, RouteParameterValue as Value } from '@amphion/http'

declare module '@amphion/http' {
  interface RouteRegistry {
    home: Params<Record<never, never>>
    'posts.show': Params<{ post: Value }>
  }
}
```

`route()`, `url().signedRoute()` and `url().temporarySignedRoute()` then check names and parameters at compile time:
- **Names.** A route name that does not exist is a type error.
- **Parameters.** A missing required parameter is a type error when you pass an object.
- **Query string.** Extra keys still become the query string.


## Errors

| Code | Meaning |
| --- | --- |
| `E_ROUTE_NOT_DEFINED` | No route has the name given to `route()` |
| `E_MISSING_ROUTE_PARAMETER` | A required parameter is missing; the message names the route and the parameter |
| `E_INVALID_SIGNATURE` | 403: a signed URL was changed, has expired, or has no signature |
| `E_ENCRYPTION_NOT_REGISTERED` | Signed URLs were used without `EncryptionServiceProvider` |

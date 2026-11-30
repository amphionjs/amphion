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
url().root() // http://localhost
```

::: info Different from Laravel
Laravel also has a `URL` facade. Amphion has only the `url()` helper, because a `URL` import would hide the global `URL` class in every file that uses it.
:::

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

`RouteRegistry` lists route names and their parameters. While it is empty, any name is accepted. A generator in Phase 3 will fill it from your routes. Until then you can declare names by hand, and `route()` then checks names and parameters at compile time:

```ts
// types/routes.ts
declare module '@amphion/http' {
  interface RouteRegistry {
    'posts.show': { post: string | number }
  }
}
```

Signed URLs (`url().signedRoute()`) come in step C of Phase 2.

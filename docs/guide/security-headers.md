# CORS and security headers

Two global middleware are on by default: `HandleCors` and `SecurityHeaders`. Turning either off takes an explicit line in `bootstrap/app.ts`.

## Security headers

Every response gets these headers, including error pages and 404s:

| Header | Default |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin`: other sites cannot embed responses without CORS (`cross-origin` for public assets) |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`, only on HTTPS requests in production |

The default CSP allows scripts, styles, images and connections only from your own origin, and no inline scripts. Pages that load assets from a CDN need a wider policy; Vite's dev server is allowed by `@amphion/vite` while it runs ([Vite](./vite.md)).

Change or remove headers in `config/http.ts`. `false` leaves a header out:

```ts
// config/http.ts
import { defineHttpConfig } from '@amphion/http'

export default defineHttpConfig({
  headers: {
    contentSecurityPolicy: "default-src 'self'; img-src 'self' https://images.example.com",
    frameOptions: false,
  },
})
```

A header the route sets itself is kept, so one route can use its own policy:

```ts
Route.get('/embed', ({ response }) => {
  response.header('content-security-policy', "frame-ancestors https://partner.example")
  return 'embeddable'
})
```

### Nonces

An inline script runs under the default policy when it carries the response's nonce: `response.cspNonce()` (or the `cspNonce()` helper) makes 128 random bits on first use, and `SecurityHeaders` then adds `'nonce-…'` to `script-src` and `style-src`. A directive the policy leaves out is created from the one it falls back to (`default-src`, or `script-src` for `script-src-elem`), so the nonce adds to what was allowed. A directive that allows `'unsafe-inline'` (without nonces or hashes) is left alone, since browsers ignore `'unsafe-inline'` next to a nonce. Each response gets a new nonce; a response that used none gets the policy unchanged.

```ts
import { cspNonce, html, Route } from '@amphion/http'

Route.get('/chart', () => html`<script nonce="${cspNonce()}">drawChart()</script>`)
```

Inertia's root view and the Vite tags use it already. Packages add sources to the policy of each response with `app.make(SecurityHeaders).contribute((ctx) => ({ 'connect-src': ['wss://realtime.example'] }))`.

HSTS needs `request.secure()` to be true. Behind a proxy that terminates TLS, that means [`trustProxy`](./requests#client-address-and-proxies) must be set.

To turn the middleware off completely:

```ts
.withMiddleware((middleware) => {
  middleware.remove(SecurityHeaders) // import { SecurityHeaders } from '@amphion/http'
})
```

## CORS

Browsers block a page on one origin from reading responses from another, unless the other side allows it with CORS headers. `HandleCors` answers preflight requests and adds those headers, as in Laravel.

**Every cross-origin request is refused until you list the origins that may call you.** This differs from Laravel, whose default allows every origin:

```ts
// config/cors.ts
import { defineCorsConfig } from '@amphion/http'

export default defineCorsConfig({
  paths: ['api/*'],
  allowedOrigins: ['https://app.example.com'],
  supportsCredentials: true,
})
```

| Option | Default | Meaning |
| --- | --- | --- |
| `paths` | `['api/*']` | Paths that answer cross-origin requests, matched like `request.is()` |
| `allowedOrigins` | `[]` | Exact origins. `'*'` allows any origin |
| `allowedOriginsPatterns` | `[]` | Regular expressions, such as `/^https:\/\/[a-z0-9-]+\.preview\.example\.com$/` |
| `allowedMethods` | `['*']` | `*` allows the method the preflight asks for |
| `allowedHeaders` | `['*']` | `*` allows the headers the preflight asks for |
| `exposedHeaders` | `[]` | Response headers that scripts may read |
| `maxAge` | none | How long browsers may cache a preflight, such as `'1h'` |
| `supportsCredentials` | `false` | Allow cookies and `Authorization` on cross-origin requests |

How it behaves:

- **Preflights.** A preflight (`OPTIONS` with `Access-Control-Request-Method`) to a matching path gets `204` and never reaches the router.
- **Disallowed origins.** A request from an origin that is not allowed gets no CORS headers. The browser then blocks the response, and the server never says which origins are allowed.
- **Allowed origins.** The response names the exact origin, never `*`, unless `allowedOrigins` is `['*']`. It always carries `Vary: Origin` so caches keep origins apart.
- **`*` with credentials.** This combination is refused at boot with `E_INVALID_CORS_CONFIG`. Browsers ignore it anyway, and allowing every origin to send your users' cookies would let any site act as them.

CORS is not authentication. It only controls what browsers let other sites read. Non-browser clients ignore it.

## Errors

| Code | Meaning |
| --- | --- |
| `E_INVALID_CORS_CONFIG` | `config/cors.ts` allows every origin together with credentials |

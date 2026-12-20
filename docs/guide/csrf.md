# CSRF protection

A cross-site request forgery is a page on another site that makes your user's browser send a form to your app. The browser adds your session cookie, so without protection the app would act on it as if the user had sent it.

`@amphion/session` protects every route in `routes/web.ts`, as Laravel does. A `POST`, `PUT`, `PATCH` or `DELETE` is refused with **419** (`E_CSRF_TOKEN_MISMATCH`, "CSRF token mismatch.") unless both checks pass:

1. **The browser does not say it came from another site.** A request with `Sec-Fetch-Site: cross-site` is refused, whatever token it carries. Browsers too old to send `Sec-Fetch-Site` are judged by `Origin`, which must name this host or the host of `app.url`.
2. **It carries the session's CSRF token**, compared in constant time.

The header check stops most forged requests cheaply; the token covers older browsers and the cases headers miss. `GET`, `HEAD` and `OPTIONS` requests are not checked, so never change data in a `GET` route.

::: info Different from Laravel
Laravel checks only the token. Amphion also refuses requests the browser marks as cross-site.
:::

## Sending the token

[Inertia pages](./frontend) need nothing: Inertia's visits and forms send the `XSRF-TOKEN` cookie back in the `X-XSRF-TOKEN` header ([below](#the-xsrf-token-cookie)).

In an HTML form, add the hidden `_token` field with `csrfField()`, the equivalent of Blade's `@csrf`:

```ts
import { Route } from '@amphion/http'
import { csrfField } from '@amphion/session'

Route.get('/profile/edit', () => `
  <form method="POST" action="/profile">
    ${csrfField()}
    <input name="name">
    <button>Save</button>
  </form>
`)
```

`csrfToken()` returns the token itself, for a `<meta name="csrf-token">` tag, from which scripts send it in the `X-CSRF-TOKEN` header.

### The XSRF-TOKEN cookie

Every web response also sets an encrypted `XSRF-TOKEN` cookie that scripts can read. Inertia, Axios and Angular send it back in the `X-XSRF-TOKEN` header by themselves, so single-page apps on the same site need no extra code. Turn it off with `xsrfCookie: false` (below).

## Excluding routes

Webhooks from other services cannot know the token. Exclude their paths in `bootstrap/app.ts`, like Laravel 11's `validateCsrfTokens()`:

```ts
import { Application } from '@amphion/core'
import '@amphion/session'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withMiddleware((middleware) => {
    middleware.validateCsrfTokens({ except: ['stripe/*', 'webhooks/github'] })
  })
  .create()
```

Verify those requests another way, such as the provider's signature header.

To turn the check off completely (rarely right), remove the middleware from the group: `middleware.web({ remove: [ValidateCsrfToken] })`.

## When users see 419

A 419 usually means the form's page was open longer than the session lifetime, or the session was regenerated in another tab (logging in or out gives a new token). JSON clients get `{ "message": "CSRF token mismatch.", "code": "E_CSRF_TOKEN_MISMATCH" }`. Render your own page with `exceptions.render(TokenMismatchException, ...)`.

Behind a proxy, modern browsers are judged by `Sec-Fetch-Site`, which does not depend on the `Host` header the proxy passes on. For older browsers the `Origin` check compares hosts, not schemes (a proxy that ends TLS is fine), against the request's host and `app.url`: set `APP_URL`, or configure `trustProxy` so `X-Forwarded-Host` is used.

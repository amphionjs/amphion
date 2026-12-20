# @amphion/http

## 0.5.0

### Minor Changes

- ada61ab: For the frontend: `ServeStaticFiles` serves `public/` (global middleware, `static` in `config/http.ts`), a CSP nonce per response (`response.cspNonce()`, `cspNonce()`) that `SecurityHeaders` adds to `script-src` and `style-src`, `SecurityHeaders.contribute()` for extra sources, the escaping `html` template (`html`, `raw`, `SafeHtml`, `escapeHtml`), `Responsable` return values (`toResponse(ctx)`), and `request.getPreferredLanguage()` / `getLanguages()`.

### Patch Changes

- ada61ab: Shutting down no longer waits seconds for a keep-alive connection whose response was still being written when `close()` began (a file or a stream): it is closed as soon as the response ends.
- Updated dependencies [ada61ab]
- Updated dependencies [ada61ab]
  - @amphion/core@0.5.0
  - @amphion/cli@0.5.0
  - @amphion/encryption@0.5.0

## 0.4.0

### Minor Changes

- 5e3f1e3: The development error page is Amphion's own instead of Youch's: the source around each frame of the app, the fix hint and causes, the request with secret headers, query and route parameters redacted, and a "Copy as Markdown" button, under a nonce-only CSP without inline handlers. `youch` is no longer a dependency.

### Patch Changes

- Updated dependencies [5e3f1e3]
  - @amphion/cli@0.4.0
  - @amphion/core@0.4.0
  - @amphion/encryption@0.4.0

## 0.3.0

### Minor Changes

- c17a9e0: Responses send `Cross-Origin-Resource-Policy: same-origin` by default (`headers.crossOriginResourcePolicy` changes it), and error pages add `base-uri 'none'`, `form-action 'none'` and `frame-ancestors 'self'` to their Content Security Policy, so other sites cannot frame them.
- 531c42e: Added `url().previous()`, and `redirect().back()` now falls back to the session's last page when there is no `Referer`. The app's `withMiddleware()` now runs after every provider's `register()` and before any `boot()`, so it can remove middleware a package added.
- 7f1f3f9: Added rate limiting: `RateLimiter` (named limiters with `Limit`, and `attempt`, `hit`, `tooManyAttempts`, `availableIn`, `clear`), and the `throttle` middleware, which counts atomically before comparing. Added `redirect().guest()`, `intended()` and `setIntendedUrl()`, and `router.substituteBindings()`.
- 3233928: `route()` and `signedRoute()` take a `root` option (such as `app.url` for links sent by email, instead of the request's `Host`), and the redirector has Laravel's `getIntendedUrl()`.

### Patch Changes

- 3233928: Fixed "union type too complex" errors from `route()`, `redirect().route()` and `temporarySignedRoute()` in apps with many typed routes.
- @amphion/cli@0.3.0
  - @amphion/core@0.3.0
  - @amphion/encryption@0.3.0

## 0.2.0

### Minor Changes

- 03c1110: Groundwork for the database layer and the ORM (Phase 4; `@amphion/database` and `@amphion/orm` get their own changeset when they are first released).
  
  - `@amphion/core`: `container.call()` takes values for some of the listed dependencies.
  - `@amphion/cli`: `confirmToProceed()` for destructive commands; generators in other packages bring their own stubs (`static stubs`), which `stub:publish` copies.
  - `@amphion/http`: implicit route model binding for controller actions that list the model in `static methods`; the current request is shared with packages that cannot import http (`REQUEST_KEY`), and the router through `ROUTER_KEY`.

### Patch Changes

- Updated dependencies [03c1110]
  - @amphion/core@0.2.0
  - @amphion/cli@0.2.0
  - @amphion/encryption@0.2.0

## 0.1.0

### Minor Changes

- First release of the Amphion framework (v0.1): the service container, providers, typed config and env (core), AES-256-GCM encryption and signed values (encryption), the HTTP server, router, middleware and error handling (http), Form Requests on VineJS (validator), and the lyre CLI with generators, key:generate, route:list and tinker (cli).

### Patch Changes

- Updated dependencies
  - @amphion/core@0.1.0
  - @amphion/encryption@0.1.0
  - @amphion/cli@0.1.0

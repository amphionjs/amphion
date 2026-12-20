# @amphion/core

## 0.5.0

### Minor Changes

- ada61ab: `app.getLocale()`, `setLocale()`, `isLocale()` and `getFallbackLocale()`, from `app.locale` and `app.fallbackLocale` in `config/app.ts`. Inside a request, `setLocale()` changes only that request. A locale that is not a language tag throws `E_INVALID_LOCALE`.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

### Minor Changes

- 03c1110: Groundwork for the database layer and the ORM (Phase 4; `@amphion/database` and `@amphion/orm` get their own changeset when they are first released).
  
  - `@amphion/core`: `container.call()` takes values for some of the listed dependencies.
  - `@amphion/cli`: `confirmToProceed()` for destructive commands; generators in other packages bring their own stubs (`static stubs`), which `stub:publish` copies.
  - `@amphion/http`: implicit route model binding for controller actions that list the model in `static methods`; the current request is shared with packages that cannot import http (`REQUEST_KEY`), and the router through `ROUTER_KEY`.

## 0.1.0

### Minor Changes

- First release of the Amphion framework (v0.1): the service container, providers, typed config and env (core), AES-256-GCM encryption and signed values (encryption), the HTTP server, router, middleware and error handling (http), Form Requests on VineJS (validator), and the lyre CLI with generators, key:generate, route:list and tinker (cli).

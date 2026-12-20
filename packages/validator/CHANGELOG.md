# @amphion/validator

## 0.5.0

### Minor Changes

- ada61ab: With `@amphion/translation` installed, `ValidationException`'s summary ("The given data was invalid.", "(and N more errors)"), the password broker's messages and the pagination links' labels are translated into the request's locale.

### Patch Changes

- Updated dependencies [ada61ab]
- Updated dependencies [ada61ab]
- Updated dependencies [ada61ab]
  - @amphion/http@0.5.0
  - @amphion/core@0.5.0

## 0.4.0

### Minor Changes

- 5e3f1e3: Amphion's own validator replaces VineJS: Laravel's rules as typed fluent schemas (`v.object({ email: v.string().email().max(255).unique('users') })`), required by default with `nullable()`, `sometimes()`, `default()` and the `required*` / `prohibited*` conditions, Laravel's English messages under the same keys, file rules that read the file's bytes, closure and class rules, `v.macro()`, and Standard Schema both ways. `vine` is no longer exported; use `v`.

### Patch Changes

- Updated dependencies [5e3f1e3]
  - @amphion/http@0.4.0
  - @amphion/core@0.4.0

## 0.3.0

### Minor Changes

- 531c42e: `ValidationException` gained Laravel's `errorBag` and `redirectTo`, and a `browserRenderer` hook that `@amphion/session` uses to redirect browsers back with the errors and the old input.
- 3233928: Form Requests accept Laravel's `redirect`, `redirectRoute` and `errorBag` fields for browsers after a failed validation.

### Patch Changes

- 7f1f3f9: `AuthorizationException` accepts a status and a code, so gates and policies can deny with them.
- c17a9e0: The 422 error page's Content Security Policy also forbids forms and `<base>`, and framing by other sites.
- Updated dependencies [c17a9e0]
- Updated dependencies [3233928]
- Updated dependencies [531c42e]
- Updated dependencies [7f1f3f9]
- Updated dependencies [3233928]
  - @amphion/http@0.3.0
  - @amphion/core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [03c1110]
  - @amphion/core@0.2.0
  - @amphion/http@0.2.0

## 0.1.0

### Minor Changes

- First release of the Amphion framework (v0.1): the service container, providers, typed config and env (core), AES-256-GCM encryption and signed values (encryption), the HTTP server, router, middleware and error handling (http), Form Requests on VineJS (validator), and the lyre CLI with generators, key:generate, route:list and tinker (cli).

### Patch Changes

- Updated dependencies
  - @amphion/core@0.1.0
  - @amphion/http@0.1.0

# @amphion/validator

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

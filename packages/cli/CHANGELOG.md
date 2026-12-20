# @amphion/cli

## 0.5.0

### Minor Changes

- ada61ab: `lyre serve` starts Vite's dev server next to the app when it has a `vite.config.ts` (`--no-vite` to skip it), and stops both together. Node loads the Vite config (`--configLoader native`), so flags such as `--conditions` reach its imports.

### Patch Changes

- Updated dependencies [ada61ab]
  - @amphion/core@0.5.0
  - @amphion/encryption@0.5.0

## 0.4.0

### Minor Changes

- 5e3f1e3: `make:rule` writes a validation rule class to `app/Rules`, and `make:request` writes rules with the new `v` schemas.

### Patch Changes

- @amphion/core@0.4.0
  - @amphion/encryption@0.4.0

## 0.3.0

### Patch Changes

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
  - @amphion/encryption@0.2.0

## 0.1.0

### Minor Changes

- First release of the Amphion framework (v0.1): the service container, providers, typed config and env (core), AES-256-GCM encryption and signed values (encryption), the HTTP server, router, middleware and error handling (http), Form Requests on VineJS (validator), and the lyre CLI with generators, key:generate, route:list and tinker (cli).

### Patch Changes

- Updated dependencies
  - @amphion/core@0.1.0
  - @amphion/encryption@0.1.0

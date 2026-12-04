---
"@amphion/core": minor
"@amphion/cli": minor
"@amphion/http": minor
---

Groundwork for the database layer and the ORM (Phase 4; `@amphion/database` and `@amphion/orm` get their own changeset when they are first released).

- `@amphion/core`: `container.call()` takes values for some of the listed dependencies.
- `@amphion/cli`: `confirmToProceed()` for destructive commands; generators in other packages bring their own stubs (`static stubs`), which `stub:publish` copies.
- `@amphion/http`: implicit route model binding for controller actions that list the model in `static methods`; the current request is shared with packages that cannot import http (`REQUEST_KEY`), and the router through `ROUTER_KEY`.

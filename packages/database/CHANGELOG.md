# @amphion/database

## 0.5.0

### Patch Changes

- ada61ab: With `@amphion/translation` installed, `ValidationException`'s summary ("The given data was invalid.", "(and N more errors)"), the password broker's messages and the pagination links' labels are translated into the request's locale.
- Updated dependencies [ada61ab]
- Updated dependencies [ada61ab]
  - @amphion/core@0.5.0
  - @amphion/cli@0.5.0

## 0.4.0

### Minor Changes

- 5e3f1e3: `DatabaseServiceProvider` registers the presence verifier behind the validator's `unique` and `exists` rules (`DatabasePresenceVerifier`).

### Patch Changes

- Updated dependencies [5e3f1e3]
  - @amphion/cli@0.4.0
  - @amphion/core@0.4.0

## 0.3.0

### Minor Changes

- 7f1f3f9: Added the rate limiter's `database` store (`rateLimiter: { store: 'database' }` in config/http.ts) and the `make:rate-limit-table` command.

### Patch Changes

- @amphion/cli@0.3.0
  - @amphion/core@0.3.0

## 0.2.0

### Minor Changes

- First release. `@amphion/database`: connections to PostgreSQL, MySQL and SQLite (`node:sqlite`), Laravel's query builder (compiled by Knex), transactions that follow the code through AsyncLocalStorage, read/write connections, the schema builder, migrations with a lock, seeders, pagination, and the `migrate*`, `db:seed`, `db:wipe`, `make:migration` and `make:seeder` commands. `@amphion/orm`: Eloquent-style models with casts (Temporal dates), mass assignment protection, dirty tracking, events and observers, scopes, soft deletes, relations with eager loading, factories (`this.faker`), API resources, implicit route model binding, and `make:model` / `make:factory`.

### Patch Changes

- Updated dependencies [03c1110]
  - @amphion/core@0.2.0
  - @amphion/cli@0.2.0

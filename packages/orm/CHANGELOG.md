# @amphion/orm

## 0.2.0

### Minor Changes

- First release. `@amphion/database`: connections to PostgreSQL, MySQL and SQLite (`node:sqlite`), Laravel's query builder (compiled by Knex), transactions that follow the code through AsyncLocalStorage, read/write connections, the schema builder, migrations with a lock, seeders, pagination, and the `migrate*`, `db:seed`, `db:wipe`, `make:migration` and `make:seeder` commands. `@amphion/orm`: Eloquent-style models with casts (Temporal dates), mass assignment protection, dirty tracking, events and observers, scopes, soft deletes, relations with eager loading, factories (`this.faker`), API resources, implicit route model binding, and `make:model` / `make:factory`.

### Patch Changes

- Updated dependencies
- Updated dependencies [03c1110]
  - @amphion/database@0.2.0
  - @amphion/core@0.2.0
  - @amphion/cli@0.2.0
  - @amphion/encryption@0.2.0

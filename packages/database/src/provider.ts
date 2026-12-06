import type { CommandEntry } from '@amphion/cli'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import type { DatabaseConfig } from './config.ts'
import { DatabaseManager } from './manager.ts'
import { Migrator } from './migrations/migrator.ts'
import { DatabasePresenceVerifier, PRESENCE_VERIFIER_KEY } from './presence-verifier.ts'
import { DatabaseRateLimiterStore } from './rate-limiter-store.ts'

/**
 * Where `@amphion/http` looks for the rate limiter's `database` store (`rateLimiterStoreKey()`
 * there). A `Symbol.for` key, so this package does not import the HTTP layer.
 */
const RATE_LIMITER_STORE_KEY = Symbol.for('amphion.http.rateLimiterStore.database')

/** The config used when the app has no `config/database.ts`: SQLite, as in Laravel 11. */
export const DEFAULT_DATABASE_CONFIG: DatabaseConfig = {
  default: 'sqlite',
  connections: {
    sqlite: { driver: 'sqlite', database: 'database/database.sqlite' },
  },
}

/**
 * Registers the database: the `DatabaseManager` behind the `DB` and `Schema` facades, the
 * migrator, the presence verifier of the `unique` and `exists` validation rules, and the `migrate`, `db:*` and `make:migration` / `make:seeder` commands. Closes
 * every connection pool when the app shuts down.
 */
export class DatabaseServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [
    () => import('./commands/migrate.ts'),
    () => import('./commands/migrate-install.ts'),
    () => import('./commands/migrate-rollback.ts'),
    () => import('./commands/migrate-reset.ts'),
    () => import('./commands/migrate-refresh.ts'),
    () => import('./commands/migrate-fresh.ts'),
    () => import('./commands/migrate-status.ts'),
    () => import('./commands/db-seed.ts'),
    () => import('./commands/db-wipe.ts'),
    () => import('./commands/make-migration.ts'),
    () => import('./commands/make-seeder.ts'),
    () => import('./commands/make-rate-limit-table.ts'),
  ]

  #manager: DatabaseManager | undefined

  register(): void {
    const app = this.app
    app.singleton(DatabaseManager, () => {
      const config = app.config.get('database' as ConfigPath) as DatabaseConfig | undefined
      this.#manager = new DatabaseManager(config ?? DEFAULT_DATABASE_CONFIG, app.basePath)
      return this.#manager
    })
    app.singleton(Migrator, () => {
      const config = app.config.get('database' as ConfigPath) as DatabaseConfig | undefined
      return new Migrator(app.make(DatabaseManager), {
        paths: [app.databasePath('migrations')],
        table: config?.migrations?.table ?? 'migrations',
      })
    })
    // The rate limiter's `database` store, for @amphion/http.
    app.instance(
      RATE_LIMITER_STORE_KEY,
      () => new DatabaseRateLimiterStore(app.make(DatabaseManager).connection()),
    )
    // The `unique` and `exists` validation rules, for @amphion/validator.
    app.singleton(
      PRESENCE_VERIFIER_KEY,
      () => new DatabasePresenceVerifier(app.make(DatabaseManager)),
    )
  }

  async shutdown(): Promise<void> {
    await this.#manager?.disconnect()
  }
}

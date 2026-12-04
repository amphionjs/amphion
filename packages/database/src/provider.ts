import type { CommandEntry } from '@amphion/cli'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import type { DatabaseConfig } from './config.ts'
import { DatabaseManager } from './manager.ts'
import { Migrator } from './migrations/migrator.ts'

/** The config used when the app has no `config/database.ts`: SQLite, as in Laravel 11. */
export const DEFAULT_DATABASE_CONFIG: DatabaseConfig = {
  default: 'sqlite',
  connections: {
    sqlite: { driver: 'sqlite', database: 'database/database.sqlite' },
  },
}

/**
 * Registers the database: the `DatabaseManager` behind the `DB` and `Schema` facades, the
 * migrator, and the `migrate`, `db:*` and `make:migration` / `make:seeder` commands. Closes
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
  }

  async shutdown(): Promise<void> {
    await this.#manager?.disconnect()
  }
}

/**
 * Base class of migration files, like Laravel's anonymous migration classes:
 *
 * ```ts
 * // database/migrations/2026_12_04_000000_create_flights_table.ts
 * import { Migration, Schema } from '@amphion/database'
 *
 * export default class extends Migration {
 *   async up() {
 *     await Schema.create('flights', (table) => {
 *       table.id()
 *       table.string('name')
 *       table.timestamps()
 *     })
 *   }
 *
 *   async down() {
 *     await Schema.dropIfExists('flights')
 *   }
 * }
 * ```
 *
 * Optional fields (none needs `override`):
 * - `connection = 'pgsql'` runs the migration, and its `Schema` calls, on another connection;
 * - `withinTransaction = false` runs it outside a transaction. By default each migration runs in
 *   one on PostgreSQL and SQLite; MySQL cannot roll back schema changes, so it never does.
 */
export abstract class Migration {
  /** Makes the changes. */
  abstract up(): void | Promise<void>
}

/** What the migrator reads from a migration instance. */
export interface MigrationInstance {
  up(): void | Promise<void>
  down?(): void | Promise<void>
  connection?: string
  withinTransaction?: boolean
}

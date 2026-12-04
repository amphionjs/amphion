import { Application } from '@amphion/core'
import { DatabaseNotRegisteredException } from './errors.ts'
import { DatabaseManager } from './manager.ts'
import { SchemaBuilder } from './schema/builder.ts'

/** The app's database manager, or `E_DATABASE_NOT_REGISTERED`. */
export function databaseManager(): DatabaseManager {
  const app = Application.getInstance()
  if (!app?.bound(DatabaseManager)) {
    throw new DatabaseNotRegisteredException('The database is not available.')
  }
  return app.make(DatabaseManager)
}

/**
 * The database, like Laravel's `DB` facade:
 *
 * ```ts
 * import { DB } from '@amphion/database'
 *
 * const users = await DB.table('users').where('active', true).get()
 * await DB.transaction(async () => {
 *   await DB.table('accounts').where('id', 1).decrement('balance', 100)
 *   await DB.table('accounts').where('id', 2).increment('balance', 100)
 * })
 * ```
 *
 * Each access forwards to the `DatabaseManager` of the current application.
 */
export const DB: DatabaseManager = new Proxy({} as DatabaseManager, {
  get(_target, property) {
    const manager = databaseManager()
    const value = Reflect.get(manager, property, manager) as unknown
    return typeof value === 'function' ? value.bind(manager) : value
  },
})

/** The `Schema` facade: a {@link SchemaBuilder} on the default connection, or a named one. */
export interface SchemaFacade
  extends Pick<
    SchemaBuilder,
    | 'create'
    | 'table'
    | 'drop'
    | 'dropIfExists'
    | 'rename'
    | 'hasTable'
    | 'hasColumn'
    | 'hasColumns'
    | 'getColumnListing'
    | 'getTables'
    | 'dropAllTables'
    | 'dropAllViews'
    | 'enableForeignKeyConstraints'
    | 'disableForeignKeyConstraints'
    | 'withoutForeignKeyConstraints'
    | 'getConnection'
  > {
  /** The schema builder of another connection: `Schema.connection('analytics').create(...)`. */
  connection(name?: string): SchemaBuilder
}

/**
 * Creates and changes tables, like Laravel's `Schema` facade. Used in migrations:
 *
 * ```ts
 * await Schema.create('flights', (table) => {
 *   table.id()
 *   table.string('name')
 *   table.timestamps()
 * })
 * ```
 */
export const Schema: SchemaFacade = new Proxy({} as SchemaFacade, {
  get(_target, property) {
    const manager = databaseManager()
    if (property === 'connection') {
      return (name?: string) => new SchemaBuilder(manager.connection(name))
    }
    const builder = new SchemaBuilder(manager.connection())
    const value = Reflect.get(builder, property, builder) as unknown
    return typeof value === 'function' ? value.bind(builder) : value
  },
})

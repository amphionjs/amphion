import type { Knex } from 'knex'
import { type Connection, connectionInternals, type Executor } from '../connection.ts'
import { Blueprint } from './blueprint.ts'

/** Collects a blueprint, then applies it to a Knex table builder of the right executor. */
function define(
  table: string,
  connection: Connection,
  callback: (table: Blueprint) => void,
): Blueprint {
  const blueprint = new Blueprint(table, connection.driver)
  callback(blueprint)
  return blueprint
}

/**
 * Creates and changes tables, like Laravel's `Schema` facade. `Schema.create()` and
 * `Schema.table()` take a callback that receives a {@link Blueprint}.
 */
export class SchemaBuilder {
  readonly #connection: Connection

  constructor(connection: Connection) {
    this.#connection = connection
  }

  /** The connection the schema changes run on. */
  getConnection(): Connection {
    return this.#connection
  }

  #run(build: (exec: Executor) => Knex.SchemaBuilder | Knex.Raw): Promise<unknown> {
    return connectionInternals(this.#connection).run('write', build)
  }

  /** Creates a table. */
  async create(table: string, callback: (table: Blueprint) => void): Promise<void> {
    const blueprint = define(table, this.#connection, callback)
    await this.#run((exec) =>
      exec.schema.createTable(table, (builder) => blueprint.apply(builder, exec)),
    )
  }

  /** Changes a table: add, change, rename or drop columns and indexes. */
  async table(table: string, callback: (table: Blueprint) => void): Promise<void> {
    const blueprint = define(table, this.#connection, callback)
    await this.#run((exec) =>
      exec.schema.alterTable(table, (builder) => blueprint.apply(builder, exec)),
    )
  }

  /** Drops a table. */
  async drop(table: string): Promise<void> {
    await this.#run((exec) => exec.schema.dropTable(table))
  }

  /** Drops a table if it exists. */
  async dropIfExists(table: string): Promise<void> {
    await this.#run((exec) => exec.schema.dropTableIfExists(table))
  }

  /** Renames a table. */
  async rename(from: string, to: string): Promise<void> {
    // Knex types renameTable() as a promise; it is a schema builder like the others.
    await this.#run((exec) => exec.schema.renameTable(from, to) as unknown as Knex.SchemaBuilder)
  }

  /** True when the table exists. */
  async hasTable(table: string): Promise<boolean> {
    const tables = await this.getTables()
    return tables.includes(table)
  }

  /** True when the table has the column. */
  async hasColumn(table: string, column: string): Promise<boolean> {
    return (await this.getColumnListing(table)).includes(column)
  }

  /** True when the table has every one of the columns. */
  async hasColumns(table: string, columns: readonly string[]): Promise<boolean> {
    const listing = await this.getColumnListing(table)
    return columns.every((column) => listing.includes(column))
  }

  /** The column names of a table, in order. */
  async getColumnListing(table: string): Promise<string[]> {
    const rows = await this.#select(
      this.#connection.driver === 'pgsql'
        ? [
            'select column_name as name from information_schema.columns where table_schema = current_schema() and table_name = ? order by ordinal_position',
            [table],
          ]
        : this.#connection.driver === 'mysql'
          ? [
              'select column_name as name from information_schema.columns where table_schema = database() and table_name = ? order by ordinal_position',
              [table],
            ]
          : ['select name from pragma_table_info(?)', [table]],
    )
    return rows.map((row) => String(row.name ?? row.NAME))
  }

  /** The names of the tables in the database (the current schema on PostgreSQL). */
  async getTables(): Promise<string[]> {
    const rows = await this.#select(
      this.#connection.driver === 'pgsql'
        ? [
            'select tablename as name from pg_tables where schemaname = current_schema() order by tablename',
            [],
          ]
        : this.#connection.driver === 'mysql'
          ? [
              "select table_name as name from information_schema.tables where table_schema = database() and table_type = 'BASE TABLE' order by table_name",
              [],
            ]
          : [
              "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
              [],
            ],
    )
    return rows.map((row) => String(row.name ?? row.NAME))
  }

  async #select([sql, bindings]: [string, unknown[]]): Promise<Record<string, unknown>[]> {
    return this.#connection.select(sql, bindings)
  }

  /** Drops every table, for `migrate:fresh` and `db:wipe`. */
  async dropAllTables(): Promise<void> {
    const tables = await this.getTables()
    if (tables.length === 0) return
    const driver = this.#connection.driver
    await this.withoutForeignKeyConstraints(async () => {
      if (driver === 'pgsql') {
        await this.#connection.statement(
          `drop table ${tables.map(() => '??').join(', ')} cascade`,
          tables,
        )
        return
      }
      for (const table of tables) await this.#run((exec) => exec.schema.dropTableIfExists(table))
    })
  }

  /** Drops every view. */
  async dropAllViews(): Promise<void> {
    const driver = this.#connection.driver
    const rows = await this.#select(
      driver === 'pgsql'
        ? ['select viewname as name from pg_views where schemaname = current_schema()', []]
        : driver === 'mysql'
          ? [
              'select table_name as name from information_schema.views where table_schema = database()',
              [],
            ]
          : ["select name from sqlite_master where type = 'view'", []],
    )
    for (const row of rows) {
      const name = String(row.name ?? row.NAME)
      await this.#run((exec) => exec.schema.dropViewIfExists(name))
    }
  }

  /** Turns foreign key checks on. */
  async enableForeignKeyConstraints(): Promise<void> {
    await this.#connection.statement(this.#foreignKeySql(true))
  }

  /** Turns foreign key checks off. */
  async disableForeignKeyConstraints(): Promise<void> {
    await this.#connection.statement(this.#foreignKeySql(false))
  }

  /** Runs `callback` with foreign key checks off. */
  async withoutForeignKeyConstraints<T>(callback: () => Promise<T>): Promise<T> {
    if (this.#connection.driver === 'pgsql') return callback()
    const run = async (): Promise<T> => {
      await this.disableForeignKeyConstraints()
      try {
        return await callback()
      } finally {
        await this.enableForeignKeyConstraints()
      }
    }
    // The setting belongs to one MySQL session: a transaction keeps every statement on it.
    return this.#connection.driver === 'mysql' && this.#connection.transactionLevel() === 0
      ? this.#connection.transaction(run)
      : run()
  }

  #foreignKeySql(on: boolean): string {
    switch (this.#connection.driver) {
      case 'mysql':
        return `SET FOREIGN_KEY_CHECKS=${on ? 1 : 0}`
      case 'sqlite':
        return `PRAGMA foreign_keys = ${on ? 'ON' : 'OFF'}`
      default:
        return on ? 'SET CONSTRAINTS ALL IMMEDIATE' : 'SET CONSTRAINTS ALL DEFERRED'
    }
  }
}

import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { type Connection, connectionInternals } from '../connection.ts'
import { MigrationException, MigrationLockedException } from '../errors.ts'
import type { DatabaseManager } from '../manager.ts'
import { SchemaBuilder } from '../schema/builder.ts'
import type { MigrationInstance } from './migration.ts'

/** A migration file. */
export interface MigrationFile {
  /** The file name without its extension: `2026_12_04_000000_create_users_table`. */
  name: string
  path: string
}

/** One migration the migrator ran (or, with `pretend`, would run). */
export interface MigrationResult {
  name: string
  /** Milliseconds it took. */
  time: number
  /** With `pretend`: the SQL it would run. */
  queries?: { sql: string; bindings: unknown[] }[]
}

/** A migration and whether it ran, for `migrate:status`. */
export interface MigrationStatus {
  name: string
  ran: boolean
  batch: number | null
}

/** Options of {@link Migrator}. */
export interface MigratorOptions {
  /** Folders with migration files. */
  paths: string[]
  /** The table that records the migrations that ran. */
  table: string
}

const EXTENSIONS = /\.(ts|js|mjs|mts)$/
const LOCK_NAME = 'amphion_migrations'
// A fixed key for PostgreSQL's advisory lock ("amph" as a number).
const PG_LOCK_KEY = 1_634_562_152
const LOCK_WAIT_MS = 60_000

/**
 * Runs migration files in order and records them in the `migrations` table, in batches, like
 * Laravel's migrator. While it migrates, it holds a database lock, so two deploys running
 * `migrate` at once take turns instead of running the same migration twice.
 */
export class Migrator {
  readonly manager: DatabaseManager
  readonly options: MigratorOptions
  #connectionName: string | undefined
  /** Runs in this process wait for each other, before the database lock is even tried. */
  #queue: Promise<unknown> = Promise.resolve()

  constructor(manager: DatabaseManager, options: MigratorOptions) {
    this.manager = manager
    this.options = options
  }

  /** Uses another connection for the `migrations` table (`--database`). */
  usingConnection(name: string | undefined): this {
    this.#connectionName = name
    return this
  }

  /** The connection holding the `migrations` table. */
  connection(): Connection {
    return this.manager.connection(this.#connectionName)
  }

  // Files ------------------------------------------------------------------------------------

  /** Every migration file, sorted by name (so by its timestamp). */
  files(): MigrationFile[] {
    const files = new Map<string, MigrationFile>()
    for (const dir of this.options.paths) {
      if (!existsSync(dir)) continue
      for (const entry of readdirSync(dir)) {
        if (!EXTENSIONS.test(entry) || entry.endsWith('.d.ts')) continue
        const name = basename(entry).replace(EXTENSIONS, '')
        files.set(name, { name, path: join(dir, entry) })
      }
    }
    return [...files.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async #load(file: MigrationFile): Promise<MigrationInstance> {
    const module = (await import(pathToFileURL(file.path).href)) as { default?: unknown }
    const Class = module.default
    if (typeof Class !== 'function') {
      throw new MigrationException(`Migration [${file.name}] has no default export.`, {
        help: 'Export the migration class: export default class extends Migration { ... }',
      })
    }
    const instance = new (Class as new () => MigrationInstance)()
    if (typeof instance.up !== 'function') {
      throw new MigrationException(`Migration [${file.name}] has no up() method.`)
    }
    return instance
  }

  // The repository (the migrations table) ------------------------------------------------------

  #schema(): SchemaBuilder {
    return new SchemaBuilder(this.connection())
  }

  /** True when the `migrations` table exists. */
  repositoryExists(): Promise<boolean> {
    return this.#schema().hasTable(this.options.table)
  }

  /** Creates the `migrations` table if it is missing. */
  async createRepository(): Promise<void> {
    if (await this.repositoryExists()) return
    await this.#schema().create(this.options.table, (table) => {
      table.increments('id')
      table.string('migration')
      table.integer('batch')
    })
  }

  /** The migrations that ran, by name, with their batch. */
  async ran(): Promise<Map<string, number>> {
    if (!(await this.repositoryExists())) return new Map()
    const rows = await this.connection()
      .table(this.options.table)
      .orderBy('batch')
      .orderBy('migration')
      .getRows()
    return new Map(rows.map((row) => [String(row.migration), Number(row.batch)]))
  }

  async #lastBatch(): Promise<number> {
    const value = await this.connection().table(this.options.table).max<number | string>('batch')
    return value === null ? 0 : Number(value)
  }

  // Running -------------------------------------------------------------------------------

  /** Every migration with whether it ran. */
  async status(): Promise<MigrationStatus[]> {
    const ran = await this.ran()
    const names = new Set([...this.files().map((file) => file.name), ...ran.keys()])
    return [...names]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ name, ran: ran.has(name), batch: ran.get(name) ?? null }))
  }

  /** The migrations that have not run yet. */
  async pending(): Promise<MigrationFile[]> {
    const ran = await this.ran()
    return this.files().filter((file) => !ran.has(file.name))
  }

  /**
   * Runs the pending migrations as one new batch. With `step`, each migration gets its own batch,
   * so `migrate:rollback` undoes one at a time. With `pretend`, nothing runs: the results hold
   * the SQL instead.
   */
  async run(
    options: { pretend?: boolean; step?: boolean; onStart?: (name: string) => void } = {},
  ): Promise<MigrationResult[]> {
    return this.#locked(async () => {
      if (!options.pretend) await this.createRepository()
      const pending = await this.pending()
      if (pending.length === 0) return []
      let batch = (options.pretend ? 0 : await this.#lastBatch()) + 1
      const results: MigrationResult[] = []
      for (const file of pending) {
        options.onStart?.(file.name)
        const migration = await this.#load(file)
        const result = await this.#runMethod(file.name, migration, 'up', options.pretend === true)
        if (!options.pretend) {
          await this.connection().table(this.options.table).insert({ migration: file.name, batch })
          if (options.step) batch++
        }
        results.push(result)
      }
      return results
    }, options.pretend === true)
  }

  /**
   * Rolls back the last batch, or the last `step` migrations, or one `batch`. Runs each
   * migration's `down()` in reverse order.
   */
  async rollback(
    options: {
      step?: number
      batch?: number
      pretend?: boolean
      onStart?: (name: string) => void
    } = {},
  ): Promise<MigrationResult[]> {
    return this.#locked(async () => {
      if (!(await this.repositoryExists())) return []
      const table = this.connection().table(this.options.table)
      let rows: Record<string, unknown>[]
      if (options.step !== undefined && options.step > 0) {
        rows = await table
          .orderBy('batch', 'desc')
          .orderBy('migration', 'desc')
          .limit(options.step)
          .getRows()
      } else {
        const batch = options.batch ?? (await this.#lastBatch())
        rows = await table.where('batch', batch).orderBy('migration', 'desc').getRows()
      }
      return this.#rollbackNames(
        rows.map((row) => String(row.migration)),
        options,
      )
    }, options.pretend === true)
  }

  /** Rolls back every migration that ran. */
  async reset(
    options: { pretend?: boolean; onStart?: (name: string) => void } = {},
  ): Promise<MigrationResult[]> {
    return this.#locked(async () => {
      if (!(await this.repositoryExists())) return []
      const rows = await this.connection()
        .table(this.options.table)
        .orderBy('batch', 'desc')
        .orderBy('migration', 'desc')
        .getRows()
      return this.#rollbackNames(
        rows.map((row) => String(row.migration)),
        options,
      )
    }, options.pretend === true)
  }

  async #rollbackNames(
    names: string[],
    options: { pretend?: boolean; onStart?: (name: string) => void },
  ): Promise<MigrationResult[]> {
    const files = new Map(this.files().map((file) => [file.name, file]))
    const results: MigrationResult[] = []
    for (const name of names) {
      const file = files.get(name)
      if (file === undefined) {
        throw new MigrationException(`Migration not found: ${name}.`, {
          help: 'The migrations table lists it, but its file is gone. Restore the file to roll it back.',
        })
      }
      options.onStart?.(name)
      const migration = await this.#load(file)
      const result = await this.#runMethod(name, migration, 'down', options.pretend === true)
      if (!options.pretend) {
        await this.connection().table(this.options.table).where('migration', name).delete()
      }
      results.push(result)
    }
    return results
  }

  /** Drops every table (and, with `views`, every view) on the migrations connection. */
  async wipe(options: { views?: boolean } = {}): Promise<void> {
    const schema = this.#schema()
    if (options.views) await schema.dropAllViews()
    await schema.dropAllTables()
  }

  async #runMethod(
    name: string,
    migration: MigrationInstance,
    method: 'up' | 'down',
    pretend: boolean,
  ): Promise<MigrationResult> {
    const fn = migration[method]
    if (typeof fn !== 'function') return { name, time: 0 }
    const connectionName = migration.connection ?? this.connection().name
    const connection = this.manager.connection(connectionName)
    const inTransaction = migration.withinTransaction ?? connection.driver !== 'mysql'

    // Inside the migration, Schema and DB use its connection.
    const previous = this.manager.getDefaultConnection()
    this.manager.setDefaultConnection(connectionName)
    const started = performance.now()
    try {
      const call = async () => {
        await fn.call(migration)
      }
      if (pretend) {
        const queries = await connectionInternals(connection).pretend(call)
        return { name, time: 0, queries }
      }
      if (inTransaction) await connection.transaction(call)
      else await call()
      return { name, time: Math.round((performance.now() - started) * 100) / 100 }
    } finally {
      this.manager.setDefaultConnection(previous)
    }
  }

  // Locking ------------------------------------------------------------------------------

  /**
   * Holds a lock on the database while `callback` runs: PostgreSQL's advisory lock or MySQL's
   * `GET_LOCK`, on a session kept for the purpose. SQLite allows one writer at a time anyway.
   */
  #locked<T>(callback: () => Promise<T>, skip: boolean): Promise<T> {
    const run = this.#queue.then(() => this.#databaseLock(callback, skip))
    this.#queue = run.catch(() => undefined)
    return run
  }

  async #databaseLock<T>(callback: () => Promise<T>, skip: boolean): Promise<T> {
    const connection = this.connection()
    if (skip || connection.driver === 'sqlite') return callback()
    // The lock lives on its own connection, outside the pool the migrations use, so a small
    // pool (max: 1) cannot wait on itself.
    const knex = connectionInternals(connection).dedicated()
    const client = knex.client as {
      acquireConnection(): Promise<unknown>
      releaseConnection(connection: unknown): Promise<void>
    }
    const session = await client.acquireConnection()
    const query = (sql: string, bindings: unknown[]) =>
      knex.raw(sql, bindings as never).connection(session as never) as unknown as Promise<unknown>
    try {
      if (connection.driver === 'pgsql') {
        const deadline = Date.now() + LOCK_WAIT_MS
        for (;;) {
          const result = (await query('select pg_try_advisory_lock(?) as locked', [
            PG_LOCK_KEY,
          ])) as {
            rows: { locked: boolean }[]
          }
          if (result.rows[0]?.locked) break
          if (Date.now() > deadline)
            throw new MigrationLockedException('The migration lock is held by another process.')
          await sleep(250)
        }
      } else {
        const result = (await query('select get_lock(?, ?) as locked', [
          LOCK_NAME,
          LOCK_WAIT_MS / 1000,
        ])) as [{ locked: number | null }[]]
        if (Number(result[0][0]?.locked) !== 1) {
          throw new MigrationLockedException('The migration lock is held by another process.')
        }
      }
      try {
        return await callback()
      } finally {
        await query(
          connection.driver === 'pgsql' ? 'select pg_advisory_unlock(?)' : 'select release_lock(?)',
          [connection.driver === 'pgsql' ? PG_LOCK_KEY : LOCK_NAME],
        ).catch(() => undefined)
      }
    } finally {
      await client.releaseConnection(session)
      await knex.destroy()
    }
  }
}

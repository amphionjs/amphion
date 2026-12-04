import { AsyncLocalStorage } from 'node:async_hooks'
import { performance } from 'node:perf_hooks'
import { RequestContext } from '@amphion/core'
import knexFactory, { type Knex } from 'knex'
import type { ConnectionConfig, DatabaseDriver } from './config.ts'
import { knexConfig } from './drivers/knex-config.ts'
import { QueryException, UniqueConstraintViolationException } from './errors.ts'
import { QueryBuilder, type Row } from './query/builder.ts'
import { Expression } from './query/expression.ts'
import { normalizeValue } from './query/values.ts'

/** A Knex pool or transaction: what queries run on. */
export type Executor = Knex | Knex.Transaction

/** A query that ran, as `DB.listen()` callbacks and the query log see it. */
export interface QueryExecuted {
  /** The SQL, with `?` placeholders. */
  sql: string
  /** The values bound to the placeholders. They may hold personal data: log them with care. */
  bindings: unknown[]
  /** Milliseconds the query took. */
  time: number
  /** The connection's name. */
  connectionName: string
}

/** A `DB.listen()` callback. */
export type QueryListener = (query: QueryExecuted) => void

interface TransactionState {
  trx: Knex.Transaction
  level: number
  /** `afterCommit()` callbacks registered at this level. */
  callbacks: (() => unknown)[]
}

/** @internal What the query and schema builders need from a connection, kept off its public type. */
export interface ConnectionInternals {
  run<T>(
    mode: 'read' | 'write',
    build: (exec: Executor) => Knex.QueryBuilder | Knex.Raw | Knex.SchemaBuilder,
  ): Promise<T>
  compile(build: (exec: Executor) => Knex.QueryBuilder | Knex.Raw): {
    sql: string
    bindings: unknown[]
    raw: string
  }
  executor(mode: 'read' | 'write'): Executor
  /** A new pool of one connection, outside the connection's pools, for the migration lock. */
  dedicated(): Knex
  /** Runs `callback` without touching the database, and returns the SQL it would have run. */
  pretend(callback: () => Promise<void>): Promise<{ sql: string; bindings: unknown[] }[]>
}

const internals = new WeakMap<Connection, ConnectionInternals>()

/** @internal */
export function connectionInternals(connection: Connection): ConnectionInternals {
  const found = internals.get(connection)
  if (found === undefined) throw new Error('Unknown connection.')
  return found
}

// PostgreSQL: 23505 unique_violation, 40001 serialization_failure, 40P01 deadlock_detected.
// MySQL: 1062 ER_DUP_ENTRY, 1213 ER_LOCK_DEADLOCK, 1205 ER_LOCK_WAIT_TIMEOUT.
// SQLite: SQLITE_CONSTRAINT_UNIQUE / _PRIMARYKEY, SQLITE_BUSY.
function driverCode(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object') return undefined
  const value = error as { code?: unknown; errno?: unknown; errstr?: unknown }
  if (typeof value.errstr === 'string') return value.errstr
  if (typeof value.code === 'string') return value.code
  if (typeof value.errno === 'number') return String(value.errno)
  return undefined
}

function isUniqueViolation(error: unknown, code: string | undefined): boolean {
  if (code === '23505' || code === 'ER_DUP_ENTRY') return true
  const message = error instanceof Error ? error.message : ''
  return /UNIQUE constraint failed|PRIMARY KEY constraint failed/.test(message)
}

function isConcurrencyError(error: unknown): boolean {
  const code = error instanceof QueryException ? error.driverCode : driverCode(error)
  if (code === '40001' || code === '40P01' || code === 'ER_LOCK_DEADLOCK') return true
  const message = error instanceof Error ? error.message : ''
  return /deadlock|database is locked|SQLITE_BUSY/i.test(message)
}

/**
 * One database connection: its pools (read and write), transactions, and query events. Get one
 * with `DB.connection('name')`; `DB.table()` uses the default connection.
 */
export class Connection {
  readonly name: string
  readonly config: ConnectionConfig
  readonly driver: DatabaseDriver
  readonly #write: Knex
  readonly #read: Knex | undefined
  readonly #transactions = new AsyncLocalStorage<TransactionState>()
  readonly #listeners: QueryListener[] = []
  readonly #pretending = new AsyncLocalStorage<{ sql: string; bindings: unknown[] }[]>()
  readonly #stickyKey: symbol
  #log: QueryExecuted[] | undefined

  constructor(name: string, config: ConnectionConfig, basePath: string) {
    this.name = name
    this.config = config
    this.driver = config.driver
    this.#stickyKey = Symbol(`amphion.db.sticky.${name}`)
    const split =
      config.driver !== 'sqlite' && (config.read !== undefined || config.write !== undefined)
    this.#write = knexFactory(knexConfig(config, basePath, split ? 'write' : undefined))
    this.#read = split ? knexFactory(knexConfig(config, basePath, 'read')) : undefined

    internals.set(this, {
      run: (mode, build) => this.#run(mode, build),
      compile: (build) => {
        const query = build(this.#write)
        const native = query.toSQL()
        return { sql: native.sql, bindings: [...native.bindings], raw: query.toString() }
      },
      executor: (mode) => this.#executor(mode),
      dedicated: () => {
        const settings = knexConfig(config, basePath, split ? 'write' : undefined)
        return knexFactory({ ...settings, pool: { ...(settings.pool ?? {}), min: 0, max: 1 } })
      },
      pretend: async (callback) => {
        const queries: { sql: string; bindings: unknown[] }[] = []
        await this.#pretending.run(queries, callback)
        return queries
      },
    })
  }

  // Queries ----------------------------------------------------------------------------------

  /** A query builder for a table: `DB.connection('pgsql').table('users')`. */
  table(table: string | Expression, as?: string): QueryBuilder {
    const query = new QueryBuilder(this)
    return query.from(table, as)
  }

  /** A query builder with no table yet. */
  query(): QueryBuilder {
    return new QueryBuilder(this)
  }

  /** Raw SQL for a query. Unsafe with user input: use `?` bindings for values. */
  raw(sql: string, bindings: readonly unknown[] = []): Expression {
    return new Expression(sql, bindings)
  }

  /** Runs a raw select and returns the rows: `DB.select('select * from users where id = ?', [1])`. */
  async select(sql: string, bindings: readonly unknown[] = []): Promise<Row[]> {
    const result = await this.#run<unknown>('read', (exec) => exec.raw(sql, this.#bind(bindings)))
    return this.#rows(result)
  }

  /** The first row of a raw select. */
  async selectOne(sql: string, bindings: readonly unknown[] = []): Promise<Row | undefined> {
    return (await this.select(sql, bindings))[0]
  }

  /** The first column of the first row of a raw select. */
  async scalar<V = unknown>(
    sql: string,
    bindings: readonly unknown[] = [],
  ): Promise<V | undefined> {
    const row = await this.selectOne(sql, bindings)
    return row === undefined ? undefined : (Object.values(row)[0] as V)
  }

  /** Runs a raw insert. */
  async insert(sql: string, bindings: readonly unknown[] = []): Promise<boolean> {
    await this.statement(sql, bindings)
    return true
  }

  /** Runs a raw update and returns the number of rows changed. */
  update(sql: string, bindings: readonly unknown[] = []): Promise<number> {
    return this.affectingStatement(sql, bindings)
  }

  /** Runs a raw delete and returns the number of rows deleted. */
  delete(sql: string, bindings: readonly unknown[] = []): Promise<number> {
    return this.affectingStatement(sql, bindings)
  }

  /** Runs any raw statement. */
  async statement(sql: string, bindings: readonly unknown[] = []): Promise<boolean> {
    await this.#run('write', (exec) => exec.raw(sql, this.#bind(bindings)))
    return true
  }

  /** Runs a raw statement and returns the number of rows it changed. */
  async affectingStatement(sql: string, bindings: readonly unknown[] = []): Promise<number> {
    const result = await this.#run<unknown>('write', (exec) => exec.raw(sql, this.#bind(bindings)))
    if (this.driver === 'mysql' && Array.isArray(result)) {
      return (result[0] as { affectedRows?: number }).affectedRows ?? 0
    }
    const value = result as { rowCount?: number; changes?: number } | undefined
    return value?.rowCount ?? value?.changes ?? 0
  }

  #bind(bindings: readonly unknown[]): never {
    return bindings.map((value) => normalizeValue(value)) as never
  }

  #rows(result: unknown): Row[] {
    if (this.driver === 'pgsql') return ((result as { rows?: Row[] }).rows ?? []) as Row[]
    if (this.driver === 'mysql') {
      const rows = (result as unknown[])[0]
      return Array.isArray(rows) ? (rows as Row[]) : []
    }
    return Array.isArray(result) ? (result as Row[]) : []
  }

  // Transactions --------------------------------------------------------------------------

  /**
   * Runs `callback` in a transaction: committed when it returns, rolled back when it throws.
   * Every query inside, on this connection, joins the transaction on its own; there is no
   * transaction object to pass around. A transaction inside another becomes a savepoint.
   *
   * `attempts` retries the whole callback on a deadlock or serialization failure.
   */
  async transaction<T>(callback: () => T | Promise<T>, attempts = 1): Promise<T> {
    const current = this.#transactions.getStore()
    if (current !== undefined) {
      const state: TransactionState = { trx: current.trx, level: current.level + 1, callbacks: [] }
      const result = await current.trx.transaction(async (savepoint) => {
        state.trx = savepoint
        return this.#transactions.run(state, callback)
      })
      current.callbacks.push(...state.callbacks)
      return result
    }
    for (let attempt = 1; ; attempt++) {
      const state: TransactionState = { trx: undefined as never, level: 1, callbacks: [] }
      try {
        const result = await this.#write.transaction(async (trx) => {
          state.trx = trx
          return this.#transactions.run(state, callback)
        })
        this.#markWritten()
        for (const done of state.callbacks) await done()
        return result
      } catch (error) {
        if (attempt < attempts && isConcurrencyError(error)) continue
        throw error
      }
    }
  }

  /** Runs `callback` once the current transaction commits, or right away outside one. */
  async afterCommit(callback: () => unknown): Promise<void> {
    const current = this.#transactions.getStore()
    if (current === undefined) {
      await callback()
      return
    }
    current.callbacks.push(callback)
  }

  /** How deep in transactions the current code runs: 0 outside one. */
  transactionLevel(): number {
    return this.#transactions.getStore()?.level ?? 0
  }

  // Events and the query log ----------------------------------------------------------------

  /** Calls `listener` after every query on this connection. */
  listen(listener: QueryListener): () => void {
    this.#listeners.push(listener)
    return () => {
      const index = this.#listeners.indexOf(listener)
      if (index !== -1) this.#listeners.splice(index, 1)
    }
  }

  /** Starts keeping every query in memory. For debugging and tests, not production. */
  enableQueryLog(): void {
    this.#log ??= []
  }

  disableQueryLog(): void {
    this.#log = undefined
  }

  /** The queries since `enableQueryLog()`. */
  getQueryLog(): QueryExecuted[] {
    return [...(this.#log ?? [])]
  }

  flushQueryLog(): void {
    if (this.#log) this.#log.length = 0
  }

  /** Closes the connection's pools. They reopen on the next query. */
  async disconnect(): Promise<void> {
    await Promise.all([this.#write.destroy(), this.#read?.destroy()])
  }

  // Running ------------------------------------------------------------------------------

  #executor(mode: 'read' | 'write'): Executor {
    const transaction = this.#transactions.getStore()
    if (transaction !== undefined) return transaction.trx
    if (this.#read === undefined || mode === 'write') return this.#write
    if (this.config.driver !== 'sqlite' && this.config.sticky && this.#wroteInRequest()) {
      return this.#write
    }
    return this.#read
  }

  #wroteInRequest(): boolean {
    return RequestContext.get()?.data.get(this.#stickyKey) === true
  }

  #markWritten(): void {
    RequestContext.get()?.data.set(this.#stickyKey, true)
  }

  async #run<T>(
    mode: 'read' | 'write',
    build: (exec: Executor) => Knex.QueryBuilder | Knex.Raw | Knex.SchemaBuilder,
  ): Promise<T> {
    const exec = this.#executor(mode)
    const query = build(exec)
    const pretending = this.#pretending.getStore()
    if (pretending !== undefined) {
      const described = this.#describe(query)
      if (described.sql !== '') pretending.push(described)
      return [] as T
    }
    const started = performance.now()
    let result: unknown
    try {
      result = await query
    } catch (error) {
      throw this.#wrap(error, query)
    }
    if (mode === 'write' && this.#transactions.getStore() === undefined) this.#markWritten()
    if (this.#listeners.length > 0 || this.#log !== undefined) {
      this.#emit(query, performance.now() - started)
    }
    return result as T
  }

  #describe(query: Knex.QueryBuilder | Knex.Raw | Knex.SchemaBuilder): {
    sql: string
    bindings: unknown[]
  } {
    try {
      const native = query.toSQL() as unknown as
        | { sql: string; bindings: readonly unknown[] }
        | { sql: string; bindings: readonly unknown[] }[]
      const list = Array.isArray(native) ? native : [native]
      return {
        sql: list.map((item) => item.sql).join(';\n'),
        bindings: list.flatMap((item) => [...(item.bindings ?? [])]),
      }
    } catch {
      return { sql: '', bindings: [] }
    }
  }

  #emit(query: Knex.QueryBuilder | Knex.Raw | Knex.SchemaBuilder, time: number): void {
    const event: QueryExecuted = {
      ...this.#describe(query),
      time: Math.round(time * 100) / 100,
      connectionName: this.name,
    }
    this.#log?.push(event)
    for (const listener of this.#listeners) listener(event)
  }

  #wrap(error: unknown, query: Knex.QueryBuilder | Knex.Raw | Knex.SchemaBuilder): unknown {
    if (error instanceof QueryException) return error
    if (!(error instanceof Error)) return error
    const { sql } = this.#describe(query)
    // Knex prefixes the SQL ("<sql> - <message>"); keep only the driver's message.
    let message = error.message
    const dash = message.indexOf(' - ')
    if (dash !== -1 && sql !== '' && message.startsWith(sql.slice(0, Math.min(sql.length, 20)))) {
      message = message.slice(dash + 3)
    }
    for (const statement of sql.split(';\n')) {
      if (message.startsWith(`${statement} - `)) message = message.slice(statement.length + 3)
    }
    const code = driverCode(error)
    const Exception = isUniqueViolation(error, code)
      ? UniqueConstraintViolationException
      : QueryException
    return new Exception(`${message} (Connection: ${this.name}, SQL: ${sql})`, {
      sql,
      connection: this.name,
      driverCode: code,
      cause: error,
    })
  }
}

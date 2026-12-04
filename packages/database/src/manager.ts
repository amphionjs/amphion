import type { DatabaseConfig } from './config.ts'
import { Connection, type QueryExecuted, type QueryListener } from './connection.ts'
import { ConnectionNotConfiguredException } from './errors.ts'
import type { QueryBuilder, Row } from './query/builder.ts'
import { Expression } from './query/expression.ts'

/**
 * Opens and keeps the app's database connections, like Laravel's `DatabaseManager`. The `DB`
 * facade forwards to it; methods without a connection name use the default connection.
 */
export class DatabaseManager {
  readonly config: DatabaseConfig
  readonly basePath: string
  readonly #connections = new Map<string, Connection>()
  readonly #listeners: QueryListener[] = []
  #default: string

  constructor(config: DatabaseConfig, basePath: string) {
    this.config = config
    this.basePath = basePath
    this.#default = config.default
  }

  /** A connection by name, opened on first use. Without a name, the default one. */
  connection(name: string = this.#default): Connection {
    let connection = this.#connections.get(name)
    if (connection === undefined) {
      const config = this.config.connections[name]
      if (config === undefined) {
        throw new ConnectionNotConfiguredException(
          `Database connection [${name}] is not configured.`,
        )
      }
      connection = new Connection(name, config, this.basePath)
      for (const listener of this.#listeners) connection.listen(listener)
      this.#connections.set(name, connection)
    }
    return connection
  }

  /** The default connection's name. */
  getDefaultConnection(): string {
    return this.#default
  }

  setDefaultConnection(name: string): void {
    this.#default = name
  }

  /** The names of the connections opened so far. */
  getConnections(): string[] {
    return [...this.#connections.keys()]
  }

  /** Closes a connection's pools (all connections without a name) and forgets them. */
  async disconnect(name?: string): Promise<void> {
    const names = name === undefined ? [...this.#connections.keys()] : [name]
    await Promise.all(
      names.map(async (key) => {
        const connection = this.#connections.get(key)
        this.#connections.delete(key)
        await connection?.disconnect()
      }),
    )
  }

  // Forwarded to the default connection ----------------------------------------------------

  /** A query builder for a table on the default connection. */
  table(table: string | Expression, as?: string): QueryBuilder {
    return this.connection().table(table, as)
  }

  /** A query builder with no table yet. */
  query(): QueryBuilder {
    return this.connection().query()
  }

  /** Raw SQL for a query. Unsafe with user input: use `?` bindings for values. */
  raw(sql: string, bindings: readonly unknown[] = []): Expression {
    return new Expression(sql, bindings)
  }

  select(sql: string, bindings: readonly unknown[] = []): Promise<Row[]> {
    return this.connection().select(sql, bindings)
  }

  selectOne(sql: string, bindings: readonly unknown[] = []): Promise<Row | undefined> {
    return this.connection().selectOne(sql, bindings)
  }

  scalar<V = unknown>(sql: string, bindings: readonly unknown[] = []): Promise<V | undefined> {
    return this.connection().scalar<V>(sql, bindings)
  }

  insert(sql: string, bindings: readonly unknown[] = []): Promise<boolean> {
    return this.connection().insert(sql, bindings)
  }

  update(sql: string, bindings: readonly unknown[] = []): Promise<number> {
    return this.connection().update(sql, bindings)
  }

  delete(sql: string, bindings: readonly unknown[] = []): Promise<number> {
    return this.connection().delete(sql, bindings)
  }

  statement(sql: string, bindings: readonly unknown[] = []): Promise<boolean> {
    return this.connection().statement(sql, bindings)
  }

  /** A transaction on the default connection. See {@link Connection.transaction}. */
  transaction<T>(callback: () => T | Promise<T>, attempts = 1): Promise<T> {
    return this.connection().transaction(callback, attempts)
  }

  afterCommit(callback: () => unknown): Promise<void> {
    return this.connection().afterCommit(callback)
  }

  transactionLevel(): number {
    return this.connection().transactionLevel()
  }

  /** Calls `listener` after every query, on every connection. */
  listen(listener: QueryListener): void {
    this.#listeners.push(listener)
    for (const connection of this.#connections.values()) connection.listen(listener)
  }

  enableQueryLog(): void {
    this.connection().enableQueryLog()
  }

  disableQueryLog(): void {
    this.connection().disableQueryLog()
  }

  getQueryLog(): QueryExecuted[] {
    return this.connection().getQueryLog()
  }

  flushQueryLog(): void {
    this.connection().flushQueryLog()
  }
}

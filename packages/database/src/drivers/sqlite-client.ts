import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

// Knex has no client for Node's built-in `node:sqlite`, so this is ours. It extends Knex's
// better-sqlite3 client, which talks to a synchronous SQLite binding with almost the same API,
// and replaces only the parts that touch the driver: opening, closing and running statements.
// Query compilation, schema changes and transactions stay Knex's own SQLite code.

const require = createRequire(import.meta.url)

interface KnexQueryObject {
  sql?: string
  bindings?: readonly unknown[]
  response?: unknown
  context?: { lastID: number; changes: number }
}

interface ClientSettings {
  filename: string
  foreignKeys?: boolean
}

type ClientBase = new (
  config: unknown,
) => {
  connectionSettings: ClientSettings
}

const BetterSqliteClient = require('knex/lib/dialects/better-sqlite3/index.js') as ClientBase

/** Turns a value into one `node:sqlite` accepts as a binding. */
function toSqlite(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value instanceof Date) return value.valueOf()
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'string' ||
    ArrayBuffer.isView(value)
  ) {
    return value as SQLInputValue
  }
  return String(value)
}

/** A Knex client on `node:sqlite`. Pass it as `client` in a Knex config. */
export class NodeSqliteClient extends BetterSqliteClient {
  _driver(): unknown {
    return { DatabaseSync }
  }

  async acquireRawConnection(): Promise<DatabaseSync> {
    const file = this.connectionSettings.filename
    // Like Laravel's first migrate, create the database file (and its folder) when missing.
    if (file !== ':memory:' && !file.startsWith('file:'))
      mkdirSync(dirname(file), { recursive: true })
    const db = new DatabaseSync(file)
    if (this.connectionSettings.foreignKeys !== false) db.exec('PRAGMA foreign_keys = ON')
    return db
  }

  async destroyRawConnection(connection: DatabaseSync): Promise<void> {
    if (connection.isOpen) connection.close()
  }

  async _query(connection: DatabaseSync, obj: KnexQueryObject): Promise<KnexQueryObject> {
    if (!obj.sql) throw new Error('The query is empty')
    const statement = connection.prepare(obj.sql)
    const bindings = (obj.bindings ?? []).map(toSqlite)
    if (statement.columns().length > 0) {
      // node:sqlite returns rows with a null prototype; give callers ordinary objects.
      obj.response = statement.all(...bindings).map((row) => ({ ...row }))
      return obj
    }
    const result = statement.run(...bindings)
    obj.response = result
    obj.context = { lastID: Number(result.lastInsertRowid), changes: Number(result.changes) }
    return obj
  }

  _formatBindings(bindings: readonly unknown[] | undefined): SQLInputValue[] {
    return (bindings ?? []).map(toSqlite)
  }
}

Object.assign(NodeSqliteClient.prototype, { driverName: 'node:sqlite' })

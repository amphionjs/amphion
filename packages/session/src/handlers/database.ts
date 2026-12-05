import type { Connection } from '@amphion/database'
import type { HttpContext } from '@amphion/http'
import { SessionTableMissingException } from '../errors.ts'
import type { SessionData, SessionHandler } from './handler.ts'

/** True when a driver error, or one of its causes, says a table does not exist. */
function isMissingTable(error: unknown): boolean {
  for (let current = error; current !== null && typeof current === 'object'; ) {
    const { code, errno, message } = current as {
      code?: unknown
      errno?: unknown
      message?: unknown
    }
    // PostgreSQL 42P01, MySQL 1146 (ER_NO_SUCH_TABLE), SQLite "no such table".
    if (code === '42P01' || code === 'ER_NO_SUCH_TABLE' || errno === 1146) return true
    if (typeof message === 'string' && /\bno such table\b/i.test(message)) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

interface SessionRow {
  payload: string
  last_activity: number | string
}

/**
 * Keeps sessions in a database table, like Laravel's `database` driver. The table has Laravel's
 * columns (`lyre make:session-table`): `id`, `user_id`, `ip_address`, `user_agent`, `payload`
 * (JSON) and `last_activity` (Unix seconds).
 */
export class DatabaseSessionHandler implements SessionHandler {
  readonly #connection: Connection
  readonly #table: string
  readonly #lifetime: number
  readonly #ctx: HttpContext | undefined
  readonly #userId: () => unknown

  constructor(options: {
    connection: Connection
    table: string
    lifetime: number
    ctx?: HttpContext
    userId?: () => unknown
  }) {
    this.#connection = options.connection
    this.#table = options.table
    this.#lifetime = options.lifetime
    this.#ctx = options.ctx
    this.#userId = options.userId ?? (() => null)
  }

  async read(id: string): Promise<SessionData | undefined> {
    let row: SessionRow | undefined
    try {
      row = (await this.#connection
        .table(this.#table)
        .where('id', id)
        .first(['payload', 'last_activity'])) as SessionRow | undefined
    } catch (error) {
      // A new app that was not migrated yet: say so, instead of an SQL error. Any other error
      // (a pool timeout, an aborted transaction) is passed on as it is.
      if (isMissingTable(error)) {
        throw new SessionTableMissingException(
          `The sessions table "${this.#table}" does not exist.`,
          {
            cause: error,
          },
        )
      }
      throw error
    }
    if (row === undefined) return undefined
    if (Number(row.last_activity) * 1000 <= Date.now() - this.#lifetime) return undefined
    try {
      const data = JSON.parse(row.payload) as unknown
      return data !== null && typeof data === 'object' ? (data as SessionData) : undefined
    } catch {
      return undefined
    }
  }

  async write(id: string, data: SessionData): Promise<void> {
    const userId = this.#userId()
    await this.#connection.table(this.#table).upsert(
      {
        id,
        user_id: typeof userId === 'number' || typeof userId === 'string' ? userId : null,
        ip_address: this.#ctx?.request.ip() ?? null,
        user_agent: this.#ctx?.request.userAgent()?.slice(0, 500) ?? null,
        payload: JSON.stringify(data),
        last_activity: Math.floor(Date.now() / 1000),
      },
      'id',
    )
  }

  async destroy(id: string): Promise<void> {
    await this.#connection.table(this.#table).where('id', id).delete()
  }

  async gc(lifetime: number): Promise<void> {
    const limit = Math.floor((Date.now() - lifetime) / 1000)
    await this.#connection.table(this.#table).where('last_activity', '<=', limit).delete()
  }
}

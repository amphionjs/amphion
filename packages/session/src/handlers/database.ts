import type { Connection } from '@amphion/database'
import type { HttpContext } from '@amphion/http'
import type { SessionData, SessionHandler } from './handler.ts'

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
    const row = (await this.#connection
      .table(this.#table)
      .where('id', id)
      .first(['payload', 'last_activity'])) as SessionRow | undefined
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

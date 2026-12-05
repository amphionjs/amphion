import type { Connection } from './connection.ts'
import { raw } from './query/expression.ts'

/** A counter, in the shape `@amphion/http`'s `RateLimiterStore` returns. */
export interface RateLimitRow {
  hits: number
  resetsAt: number
}

/**
 * Keeps rate limiter counters in a table (`node lyre.ts make:rate-limit-table`), so every process
 * and server shares them. `@amphion/http` uses it when `config/http.ts` sets
 * `rateLimiter: { store: 'database' }`.
 *
 * Each increment is one upsert (a new or expired counter starts a window, a live one adds to its
 * hits) and the read of the result, in one transaction, so concurrent requests each see their own
 * count. Expired rows are removed now and then.
 */
export class DatabaseRateLimiterStore {
  readonly #connection: Connection
  readonly #table: string

  constructor(connection: Connection, table = 'rate_limits') {
    this.#connection = connection
    this.#table = table
  }

  async increment(key: string, decaySeconds: number, amount: number): Promise<RateLimitRow> {
    const now = Date.now()
    const resetsAt = now + Math.round(decaySeconds * 1000)
    const hits = `${this.#table}.hits`
    const resets = `${this.#table}.resets_at`
    const row = await this.#connection.transaction(async () => {
      // On conflict, the table-qualified columns are the stored row (PostgreSQL, MySQL,
      // SQLite). MySQL assigns left to right, so `hits` is computed before `resets_at` changes.
      await this.#connection
        .table(this.#table)
        .upsert({ key, hits: amount, resets_at: resetsAt }, 'key', {
          hits: raw('case when ?? > ? then ?? + ? else ? end', [resets, now, hits, amount, amount]),
          resets_at: raw('case when ?? > ? then ?? else ? end', [resets, now, resets, resetsAt]),
        })
      // The upsert holds the row lock until the transaction ends, so this reads our own count.
      return this.#read(key)
    }, 3)
    if (Math.random() < 0.01) await this.#prune(now)
    return row ?? { hits: amount, resetsAt }
  }

  async get(key: string): Promise<RateLimitRow | undefined> {
    const row = await this.#read(key)
    return row === undefined || row.resetsAt <= Date.now() ? undefined : row
  }

  async delete(key: string): Promise<void> {
    await this.#connection.table(this.#table).where('key', key).delete()
  }

  async #read(key: string): Promise<RateLimitRow | undefined> {
    const row = (await this.#connection
      .table(this.#table)
      .where('key', key)
      .first(['hits', 'resets_at'])) as { hits: unknown; resets_at: unknown } | undefined
    if (row === undefined) return undefined
    return { hits: Number(row.hits), resetsAt: Number(row.resets_at) }
  }

  async #prune(now: number): Promise<void> {
    await this.#connection.table(this.#table).where('resets_at', '<=', now).delete()
  }
}

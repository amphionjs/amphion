/** A counter in a {@link RateLimiterStore}. */
export interface RateLimitRecord {
  /** Attempts counted in the current window. */
  hits: number
  /** When the window ends (Unix milliseconds). */
  resetsAt: number
}

/**
 * Where the rate limiter counts attempts: fixed windows, as Laravel's limiter keeps them in the
 * cache. A store must increment atomically, so concurrent requests never lose a hit.
 */
export interface RateLimiterStore {
  /**
   * Adds `amount` to the counter. A missing or expired counter starts a new window of
   * `decaySeconds`. Returns the counter after the increment.
   */
  increment(key: string, decaySeconds: number, amount: number): Promise<RateLimitRecord>
  /** The counter, or `undefined` when it is missing or its window has ended. */
  get(key: string): Promise<RateLimitRecord | undefined>
  /** Removes the counter. */
  delete(key: string): Promise<void>
}

/**
 * Counts in this process's memory. Each process has its own counters, so behind several
 * processes or servers use a shared store (`database`).
 */
export class MemoryRateLimiterStore implements RateLimiterStore {
  readonly #records = new Map<string, RateLimitRecord>()
  #lastSweep = Date.now()

  async increment(key: string, decaySeconds: number, amount: number): Promise<RateLimitRecord> {
    const now = Date.now()
    this.#sweep(now)
    const current = this.#records.get(key)
    const record =
      current === undefined || current.resetsAt <= now
        ? { hits: amount, resetsAt: now + decaySeconds * 1000 }
        : { hits: current.hits + amount, resetsAt: current.resetsAt }
    this.#records.set(key, record)
    return { ...record }
  }

  async get(key: string): Promise<RateLimitRecord | undefined> {
    const record = this.#records.get(key)
    if (record === undefined) return undefined
    if (record.resetsAt <= Date.now()) {
      this.#records.delete(key)
      return undefined
    }
    return { ...record }
  }

  async delete(key: string): Promise<void> {
    this.#records.delete(key)
  }

  /** Drops expired counters once a minute, so keys from many clients do not pile up. */
  #sweep(now: number): void {
    if (now - this.#lastSweep < 60_000) return
    this.#lastSweep = now
    for (const [key, record] of this.#records) {
      if (record.resetsAt <= now) this.#records.delete(key)
    }
  }
}

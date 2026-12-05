import type { HttpContext } from '../context.ts'

/** Builds the response for a request over a limit. Return a value to send, as a route does. */
export type LimitResponse = (ctx: HttpContext, headers: Record<string, string>) => unknown

/**
 * A rate limit for a named limiter, like Laravel's `Limit`:
 *
 * ```ts
 * RateLimiter.for('login', (ctx) => Limit.perMinute(5).by(ctx.request.ip()))
 * ```
 *
 * Without `by()`, every request shares one counter.
 */
export class Limit {
  /** The attempts allowed in each window. */
  readonly maxAttempts: number
  /** The window, in seconds. */
  readonly decaySeconds: number
  /** What the counter is kept for: an IP, a user id, an email... */
  key = ''
  /** A custom response when the limit is exceeded. */
  responseCallback: LimitResponse | undefined = undefined

  constructor(maxAttempts: number, decaySeconds: number) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 0) {
      throw new TypeError(`A limit needs a whole number of attempts, not ${maxAttempts}.`)
    }
    if (!Number.isFinite(decaySeconds) || decaySeconds <= 0) {
      throw new TypeError(`A limit needs a positive window, not ${decaySeconds} seconds.`)
    }
    this.maxAttempts = maxAttempts
    this.decaySeconds = decaySeconds
  }

  /** `maxAttempts` per second. */
  static perSecond(maxAttempts: number, decaySeconds = 1): Limit {
    return new Limit(maxAttempts, decaySeconds)
  }

  /** `maxAttempts` per minute. */
  static perMinute(maxAttempts: number, decayMinutes = 1): Limit {
    return new Limit(maxAttempts, decayMinutes * 60)
  }

  /** `maxAttempts` per `decayMinutes` minutes. */
  static perMinutes(decayMinutes: number, maxAttempts: number): Limit {
    return new Limit(maxAttempts, decayMinutes * 60)
  }

  /** `maxAttempts` per hour. */
  static perHour(maxAttempts: number, decayHours = 1): Limit {
    return new Limit(maxAttempts, decayHours * 3600)
  }

  /** `maxAttempts` per day. */
  static perDay(maxAttempts: number, decayDays = 1): Limit {
    return new Limit(maxAttempts, decayDays * 86400)
  }

  /** No limit, for example for administrators. */
  static none(): Limit {
    return new Limit(Number.MAX_SAFE_INTEGER, 60)
  }

  /** Keeps the counter per value: `.by(ctx.request.ip())`. */
  by(key: unknown): this {
    this.key = String(key ?? '')
    return this
  }

  /** Answers requests over the limit your way. */
  response(callback: LimitResponse): this {
    this.responseCallback = callback
    return this
  }
}

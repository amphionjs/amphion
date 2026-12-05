import { Exception } from '@amphion/core'
import type { HttpContext } from '../../context.ts'
import { ThrottleRequestsException } from '../../exceptions/http-exception.ts'
import { Limit, type LimitResponse } from '../../rate-limiting/limit.ts'
import { RateLimiterService } from '../../rate-limiting/rate-limiter.ts'
import { USER_RESOLVER_KEY } from '../../routing/keys.ts'
import type { NextFn } from '../middleware.ts'

/** `throttle:<name>` names a limiter that `RateLimiter.for()` never defined. */
export class MissingRateLimiterException extends Exception {
  static override code: string | undefined = 'E_RATE_LIMITER_NOT_DEFINED'
  static override help: string | undefined =
    "Define it in a service provider's boot(): RateLimiter.for('name', (ctx) => Limit.perMinute(60))."
}

interface CheckedLimit {
  key: string
  maxAttempts: number
  decaySeconds: number
  response: LimitResponse | undefined
}

/**
 * Limits how often a client may call a route, like Laravel's `ThrottleRequests`. Use it by its
 * alias:
 *
 * - `throttle:login` applies the limits of `RateLimiter.for('login', ...)`;
 * - `throttle:60,1` allows 60 requests a minute per user (or per IP for guests).
 *
 * Responses carry `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Over the limit, the request
 * gets 429 with `Retry-After` (`E_TOO_MANY_REQUESTS`), or the limit's own `response()`.
 *
 * Unlike Laravel, each attempt is counted before it is checked, in one atomic step, so many
 * requests sent at once cannot all slip under the limit.
 */
export class ThrottleRequests {
  static inject: readonly [typeof RateLimiterService] = [RateLimiterService]
  readonly #limiter: RateLimiterService

  constructor(limiter: RateLimiterService) {
    this.#limiter = limiter
  }

  async handle(ctx: HttpContext, next: NextFn, ...params: string[]): Promise<void> {
    const limits = await this.#limits(ctx, params)
    let tightest: { maxAttempts: number; remaining: number } | undefined
    for (const limit of limits) {
      const hits = await this.#limiter.hit(limit.key, limit.decaySeconds)
      if (hits > limit.maxAttempts) {
        await this.#exceeded(ctx, limit)
        return
      }
      const remaining = limit.maxAttempts - hits
      if (tightest === undefined || remaining < tightest.remaining) {
        tightest = { maxAttempts: limit.maxAttempts, remaining }
      }
    }
    await next()
    if (tightest !== undefined) {
      ctx.response.header('x-ratelimit-limit', tightest.maxAttempts)
      ctx.response.header('x-ratelimit-remaining', tightest.remaining)
    }
  }

  async #limits(ctx: HttpContext, params: string[]): Promise<CheckedLimit[]> {
    const [first = '60', second = '1', prefix = ''] = params
    if (/^\d+$/.test(first)) {
      const decayMinutes = Number(second)
      return [
        {
          key: `throttle:${prefix}:${await signature(ctx)}`,
          maxAttempts: Number(first),
          decaySeconds: Number.isFinite(decayMinutes) && decayMinutes > 0 ? decayMinutes * 60 : 60,
          response: undefined,
        },
      ]
    }
    const callback = this.#limiter.limiter(first)
    if (callback === undefined) {
      throw new MissingRateLimiterException(`Rate limiter [${first}] is not defined.`)
    }
    const result = await callback(ctx)
    const list = result instanceof Limit ? [result] : [...result]
    return list
      .map((limit, index) => ({
        // The position keeps two limits with the same key (or none) apart. It is taken before
        // Limit.none() entries are dropped, so a limit keeps its counter on every request.
        key: `throttle:${first}:${index}:${limit.key}`,
        maxAttempts: limit.maxAttempts,
        decaySeconds: limit.decaySeconds,
        response: limit.responseCallback,
      }))
      .filter((limit) => limit.maxAttempts < Number.MAX_SAFE_INTEGER)
  }

  async #exceeded(ctx: HttpContext, limit: CheckedLimit): Promise<void> {
    const retryAfter = Math.max(1, await this.#limiter.availableIn(limit.key))
    const headers = {
      'retry-after': String(retryAfter),
      'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + retryAfter),
      'x-ratelimit-limit': String(limit.maxAttempts),
      'x-ratelimit-remaining': '0',
    }
    if (limit.response === undefined) throw new ThrottleRequestsException(undefined, { headers })
    const result = await limit.response(ctx, headers)
    ctx.response.withHeaders(headers)
    if (result !== undefined && result !== ctx.response) ctx.response.status(429).send(result)
  }
}

/** Laravel's request signature: the user's id, or the domain and IP of a guest. */
async function signature(ctx: HttpContext): Promise<string> {
  const resolve = ctx.container.bound(USER_RESOLVER_KEY)
    ? ctx.container.make(USER_RESOLVER_KEY)
    : undefined
  const user = await resolve?.(ctx)
  if (typeof user === 'string' || typeof user === 'number') return `user:${user}`
  return `${ctx.request.host()}|${ctx.request.ip()}`
}

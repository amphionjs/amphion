import { createHash } from 'node:crypto'
import { Application, type Container, Exception, type Token } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import { HttpNotRegisteredException } from '../exceptions/errors.ts'
import type { Limit } from './limit.ts'
import { MemoryRateLimiterStore, type RateLimiterStore } from './store.ts'

/** A named limiter's callback: the limit (or limits) for a request. */
export type LimiterCallback = (
  ctx: HttpContext,
) => Limit | readonly Limit[] | Promise<Limit | readonly Limit[]>

/** Builds a store by name. */
export type RateLimiterStoreFactory = (container: Container) => RateLimiterStore

/**
 * The container key under which a package registers a store factory, so `@amphion/http` can use
 * it without importing the package: `@amphion/database` registers `database`.
 */
export function rateLimiterStoreKey(name: string): Token<RateLimiterStoreFactory> {
  return Symbol.for(`amphion.http.rateLimiterStore.${name}`) as Token<RateLimiterStoreFactory>
}

/** `config/http.ts` names a rate limiter store that nothing registered. */
export class UnknownRateLimiterStoreException extends Exception {
  static override code: string | undefined = 'E_UNKNOWN_RATE_LIMITER_STORE'
  static override help: string | undefined =
    "Set `rateLimiter.store` in config/http.ts to 'memory' or 'database' (with DatabaseServiceProvider registered)."
}

/**
 * Counts attempts in fixed windows, like Laravel's `RateLimiter`. Reach it through the
 * `RateLimiter` facade:
 *
 * ```ts
 * RateLimiter.for('api', (ctx) => Limit.perMinute(60).by(ctx.request.ip()))
 *
 * const sent = await RateLimiter.attempt(`send-message:${user.id}`, 5, () => sendMessage(), 60)
 * ```
 *
 * Every counter is async, because a shared store lives in a database.
 */
export class RateLimiterService {
  readonly #container: Container
  readonly #storeName: string
  readonly #limiters = new Map<string, LimiterCallback>()
  #store: RateLimiterStore | undefined

  constructor(container: Container, storeName = 'memory') {
    this.#container = container
    this.#storeName = storeName
  }

  /** Defines a named limiter for the `throttle:<name>` middleware. */
  for(name: string, callback: LimiterCallback): this {
    this.#limiters.set(name, callback)
    return this
  }

  /** A named limiter, or `undefined`. */
  limiter(name: string): LimiterCallback | undefined {
    return this.#limiters.get(name)
  }

  /** The store the counters live in. */
  store(): RateLimiterStore {
    if (this.#store !== undefined) return this.#store
    if (this.#storeName === 'memory') {
      this.#store = new MemoryRateLimiterStore()
      return this.#store
    }
    const key = rateLimiterStoreKey(this.#storeName)
    if (!this.#container.bound(key)) {
      throw new UnknownRateLimiterStoreException(
        `There is no rate limiter store named "${this.#storeName}".`,
      )
    }
    this.#store = this.#container.make(key)(this.#container)
    return this.#store
  }

  /** Uses another store, for example a fake in tests. */
  useStore(store: RateLimiterStore): this {
    this.#store = store
    return this
  }

  /**
   * Runs `callback` unless the key has used its attempts, and counts the attempt. Returns
   * `false` when the limit was reached, otherwise the callback's result (or `true`).
   */
  async attempt<T>(
    key: string,
    maxAttempts: number,
    callback: () => T | Promise<T>,
    decaySeconds = 60,
  ): Promise<T | true | false> {
    if (await this.tooManyAttempts(key, maxAttempts)) return false
    await this.hit(key, decaySeconds)
    const result = await callback()
    return result ?? true
  }

  /** True when the key has used `maxAttempts` in the current window. */
  async tooManyAttempts(key: string, maxAttempts: number): Promise<boolean> {
    return (await this.attempts(key)) >= maxAttempts
  }

  /** Counts one attempt. Returns the attempts in the window. */
  hit(key: string, decaySeconds = 60): Promise<number> {
    return this.increment(key, decaySeconds, 1)
  }

  /** Counts `amount` attempts. Returns the attempts in the window. */
  async increment(key: string, decaySeconds = 60, amount = 1): Promise<number> {
    return (await this.store().increment(this.cleanKey(key), decaySeconds, amount)).hits
  }

  /** The attempts in the current window. */
  async attempts(key: string): Promise<number> {
    return (await this.store().get(this.cleanKey(key)))?.hits ?? 0
  }

  /** The attempts left in the current window. */
  async remaining(key: string, maxAttempts: number): Promise<number> {
    return Math.max(0, maxAttempts - (await this.attempts(key)))
  }

  /** Laravel's other name for {@link remaining}. */
  retriesLeft(key: string, maxAttempts: number): Promise<number> {
    return this.remaining(key, maxAttempts)
  }

  /** Seconds until the window ends and the attempts reset. */
  async availableIn(key: string): Promise<number> {
    const record = await this.store().get(this.cleanKey(key))
    if (record === undefined) return 0
    return Math.max(0, Math.ceil((record.resetsAt - Date.now()) / 1000))
  }

  /** Resets the attempts of a key. */
  async clear(key: string): Promise<void> {
    await this.store().delete(this.cleanKey(key))
  }

  /** Laravel's other name for {@link clear}. */
  resetAttempts(key: string): Promise<void> {
    return this.clear(key)
  }

  /** The key as stored: a SHA-256, so any length or character is safe in every store. */
  cleanKey(key: string): string {
    return createHash('sha256').update(key).digest('hex')
  }
}

/** The app's rate limiter, or `E_HTTP_NOT_REGISTERED`. */
export function rateLimiter(): RateLimiterService {
  const app = Application.getInstance()
  if (!app?.bound(RateLimiterService)) {
    throw new HttpNotRegisteredException('The rate limiter is not available.')
  }
  return app.make(RateLimiterService)
}

/**
 * The rate limiter, like Laravel's `RateLimiter` facade. Define named limiters in a service
 * provider's `boot()`:
 *
 * ```ts
 * RateLimiter.for('login', (ctx) => [
 *   Limit.perMinute(500),
 *   Limit.perMinute(5).by(`${String(ctx.request.input('email', '')).toLowerCase()}|${ctx.request.ip()}`),
 * ])
 * ```
 */
export const RateLimiter: RateLimiterService = new Proxy({} as RateLimiterService, {
  get(_target, property) {
    const service = rateLimiter()
    const value = Reflect.get(service, property, service) as unknown
    return typeof value === 'function' ? value.bind(service) : value
  },
})

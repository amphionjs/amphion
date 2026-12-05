import { randomBytes } from 'node:crypto'
import { Arr } from '@amphion/core'
import type { SessionData, SessionHandler } from './handlers/handler.ts'
import { MessageBag } from './message-bag.ts'

const ID = /^[A-Za-z0-9_-]{40}$/

/** A new random session id: 40 URL-safe characters (240 bits). */
export function generateSessionId(): string {
  return randomBytes(30).toString('base64url')
}

/** A new random CSRF token: 40 URL-safe characters. */
export function generateToken(): string {
  return randomBytes(30).toString('base64url')
}

/** True for a value shaped like a session id. Anything else is replaced by a new id. */
export function isValidSessionId(id: unknown): id is string {
  return typeof id === 'string' && ID.test(id)
}

const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

/**
 * The session of one request, like Laravel's `Illuminate\Session\Store`. `StartSession` loads it
 * before the route runs and saves it after; reach it with `ctx.session`, `request.session()` or
 * `session()`.
 *
 * Keys may use dots: `session.put('cart.items', [])`. Values must survive `JSON.stringify()`.
 *
 * ```ts
 * ctx.session.put('locale', 'en')
 * ctx.session.flash('status', 'Profile updated!')
 * ctx.session.regenerate() // after logging in
 * ```
 */
export class Session {
  readonly #name: string
  readonly #handler: SessionHandler
  #id: string
  #attributes: SessionData = {}
  #started = false

  constructor(name: string, handler: SessionHandler, id?: unknown) {
    this.#name = name
    this.#handler = handler
    this.#id = isValidSessionId(id) ? id : generateSessionId()
  }

  // Lifecycle -------------------------------------------------------------------------------

  /**
   * Loads the session's data. An id the store does not know (missing or expired) is replaced by
   * a new one, so a client cannot choose its session id (PHP's strict mode). Such a session
   * starts empty, with a new token.
   */
  async start(): Promise<this> {
    const stored = await this.#handler.read(this.#id)
    if (stored === undefined) this.#id = generateSessionId()
    this.#attributes = { ...this.#attributes, ...(stored ?? {}) }
    if (!this.has('_token')) this.regenerateToken()
    this.#started = true
    return this
  }

  /** Ages the flash data and stores the session. */
  async save(): Promise<void> {
    this.#ageFlashData()
    await this.#handler.write(this.#id, this.#attributes)
    this.#started = false
  }

  /** True between `start()` and `save()`. */
  isStarted(): boolean {
    return this.#started
  }

  /** The session cookie's name. */
  getName(): string {
    return this.#name
  }

  /** The session id. Never show it: it is the user's key to the session. */
  getId(): string {
    return this.#id
  }

  /** Sets the id; anything that is not a valid id is replaced by a new one. */
  setId(id: unknown): this {
    this.#id = isValidSessionId(id) ? id : generateSessionId()
    return this
  }

  /** The handler the session is stored with. */
  getHandler(): SessionHandler {
    return this.#handler
  }

  // Reading ---------------------------------------------------------------------------------

  /** Every value. */
  all(): SessionData {
    return { ...this.#attributes }
  }

  /** Only the given keys. */
  only(keys: readonly string[]): SessionData {
    const result: SessionData = {}
    for (const key of keys) if (this.exists(key)) result[key] = this.get(key)
    return result
  }

  /** Every value except the given keys. */
  except(keys: readonly string[]): SessionData {
    const result = this.all()
    for (const key of keys) delete result[key]
    return result
  }

  /** True when every key is present, even with a `null` value. */
  exists(...keys: (string | readonly string[])[]): boolean {
    return keys.flat().every((key) => Arr.has(this.#attributes, key))
  }

  /** True when a key is absent. */
  missing(...keys: (string | readonly string[])[]): boolean {
    return !this.exists(...keys)
  }

  /** True when every key is present and not `null`. */
  has(...keys: (string | readonly string[])[]): boolean {
    return keys.flat().every((key) => this.get(key) !== undefined && this.get(key) !== null)
  }

  /** True when any of the keys is present and not `null`. */
  hasAny(...keys: (string | readonly string[])[]): boolean {
    return keys.flat().some((key) => this.has(key))
  }

  /** A value, or `fallback` (a value, or a function that makes one). */
  get<T = unknown>(key: string, fallback?: T | (() => T)): T {
    const value = Arr.get(this.#attributes, key)
    if (value !== undefined) return value as T
    return (typeof fallback === 'function' ? (fallback as () => T)() : fallback) as T
  }

  /** A value, removed from the session. */
  pull<T = unknown>(key: string, fallback?: T | (() => T)): T {
    const value = this.get<T>(key, fallback)
    this.forget(key)
    return value
  }

  // Writing ---------------------------------------------------------------------------------

  /** Stores a value, or several: `put('key', value)` or `put({ a: 1, b: 2 })`. */
  put(key: string | SessionData, value?: unknown): this {
    const values = typeof key === 'string' ? { [key]: value } : key
    for (const [path, item] of Object.entries(values)) Arr.set(this.#attributes, path, item)
    return this
  }

  /** Replaces the given keys, keeping the others. */
  replace(values: SessionData): this {
    return this.put(values)
  }

  /** The value of a key, stored from `callback` when it is missing. */
  async remember<T>(key: string, callback: () => T | Promise<T>): Promise<T> {
    if (this.exists(key)) return this.get<T>(key)
    const value = await callback()
    this.put(key, value)
    return value
  }

  /** Adds a value to an array: `push('user.teams', 'developers')`. */
  push(key: string, value: unknown): this {
    const list = this.get<unknown[]>(key, [])
    return this.put(key, [...(Array.isArray(list) ? list : []), value])
  }

  /** Adds to a number. Returns the new value. */
  increment(key: string, amount = 1): number {
    const value = Number(this.get(key, 0)) + amount
    this.put(key, value)
    return value
  }

  /** Subtracts from a number. Returns the new value. */
  decrement(key: string, amount = 1): number {
    return this.increment(key, -amount)
  }

  /** Removes keys. */
  forget(...keys: (string | readonly string[])[]): this {
    for (const key of keys.flat()) forget(this.#attributes, key)
    return this
  }

  /** Removes every value, including the CSRF token. */
  flush(): this {
    this.#attributes = {}
    return this
  }

  // Flash data ------------------------------------------------------------------------------

  /** Stores a value for the next request only: `flash('status', 'Saved!')`. */
  flash(key: string, value: unknown = true): this {
    this.put(key, value)
    this.push('_flash.new', key)
    this.#removeFromOldFlashData([key])
    return this
  }

  /** Stores a value for this request only. */
  now(key: string, value: unknown): this {
    this.put(key, value)
    this.push('_flash.old', key)
    return this
  }

  /** Keeps all flash data for one more request. */
  reflash(): this {
    this.#mergeNewFlashes(this.get<string[]>('_flash.old', []))
    this.put('_flash.old', [])
    return this
  }

  /** Keeps some (or all) flash data for one more request. */
  keep(...keys: (string | readonly string[])[]): this {
    const list = keys.flat()
    if (list.length === 0) return this.reflash()
    this.#mergeNewFlashes(list)
    this.#removeFromOldFlashData(list)
    return this
  }

  /** Flashes the request's input, for `old()` on the next request. */
  flashInput(input: SessionData): this {
    return this.flash('_old_input', input)
  }

  /** True when old input (or one field of it) was flashed. */
  hasOldInput(key?: string): boolean {
    const old = this.getOldInput(key)
    return key === undefined ? Object.keys(old as SessionData).length > 0 : old !== undefined
  }

  /** The flashed input of the previous request, or one field of it. */
  getOldInput(key?: string, fallback?: unknown): unknown {
    const input = this.get<SessionData>('_old_input', {})
    if (key === undefined) return input
    const value = Arr.get(input, key)
    return value === undefined ? fallback : value
  }

  /** The validation errors flashed by the previous request, in a bag (default `default`). */
  errors(bag = 'default'): MessageBag {
    const bags = this.get<Record<string, Record<string, string[]>>>('errors', {})
    const messages = bags !== null && typeof bags === 'object' ? bags[bag] : undefined
    return new MessageBag(messages ?? {})
  }

  #ageFlashData(): void {
    this.forget(this.get<string[]>('_flash.old', []))
    this.put('_flash.old', this.get<string[]>('_flash.new', []))
    this.put('_flash.new', [])
  }

  #mergeNewFlashes(keys: readonly string[]): void {
    const current = this.get<string[]>('_flash.new', [])
    this.put('_flash.new', [...new Set([...current, ...keys])])
  }

  #removeFromOldFlashData(keys: readonly string[]): void {
    const old = this.get<string[]>('_flash.old', [])
    this.put(
      '_flash.old',
      old.filter((key) => !keys.includes(key)),
    )
  }

  // Ids and tokens --------------------------------------------------------------------------

  /**
   * Gives the session a new id and a new CSRF token, keeping its data. Call it after logging in,
   * so an id an attacker planted before login is worthless (session fixation).
   */
  async regenerate(destroy = false): Promise<this> {
    await this.migrate(destroy)
    this.regenerateToken()
    return this
  }

  /** Gives the session a new id, keeping its data. With `destroy`, deletes the old one. */
  async migrate(destroy = false): Promise<this> {
    if (destroy) await this.#handler.destroy(this.#id)
    this.#id = generateSessionId()
    return this
  }

  /** Removes all data and starts a new session (a new id and token). Call it on logout. */
  async invalidate(): Promise<this> {
    this.flush()
    await this.migrate(true)
    this.regenerateToken()
    return this
  }

  /** The CSRF token. */
  token(): string {
    const token = this.get<unknown>('_token')
    return typeof token === 'string' ? token : this.regenerateToken()
  }

  /** Makes a new CSRF token. */
  regenerateToken(): string {
    const token = generateToken()
    this.put('_token', token)
    return token
  }

  /**
   * Records that the user just confirmed their password, for the `password.confirm` middleware
   * of `@amphion/auth` (Laravel's `passwordConfirmed()`).
   */
  passwordConfirmed(): this {
    return this.put('auth.password_confirmed_at', Math.floor(Date.now() / 1000))
  }

  /** The URL of the previous full page in this session. */
  previousUrl(): string | undefined {
    const url = this.get<unknown>('_previous.url')
    return typeof url === 'string' ? url : undefined
  }

  /** Records the URL of the current page. */
  setPreviousUrl(url: string): this {
    return this.put('_previous.url', url)
  }
}

/** Removes a dot path from a nested object. */
function forget(target: SessionData, path: string): void {
  const segments = path.split('.')
  let current: unknown = target
  for (const segment of segments.slice(0, -1)) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, segment)) return
    current = (current as SessionData)[segment]
  }
  const last = segments.at(-1) as string
  if (UNSAFE_KEYS.has(last)) return
  if (current !== null && typeof current === 'object') delete (current as SessionData)[last]
}

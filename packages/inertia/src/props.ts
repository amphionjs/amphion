/** A value, or a function that makes it (called only when the prop is sent). */
export type Lazy<T> = T | (() => T | Promise<T>)

/** How the client combines a prop with the one it has, on partial reloads. */
export type MergeStrategy = 'append' | 'prepend' | 'deep'

/** Options for {@link once}. */
export interface OnceOptions {
  /** The key the client remembers the value under. Default: the prop's name. */
  key?: string
  /** When the client's copy expires: a `Date`, or milliseconds from now. Default: never. */
  expiresAt?: Date | number
}

/**
 * A prop with special handling, made by {@link optional}, {@link defer}, {@link always},
 * {@link merge}, {@link deepMerge} or {@link once}. Its methods combine kinds:
 * `defer(() => posts).merge()`, `optional(() => plans).once()`.
 *
 * `T` is what the page receives; `Opt` is `true` when the page may not have it (optional and
 * deferred props), which {@link InferPageProps} turns into an optional property.
 */
export class InertiaProp<T, Opt extends boolean = false> {
  /** Types only: what the page receives, and whether it may be missing. */
  declare readonly '~prop': { value: T; optional: Opt }
  readonly value: Lazy<T>
  /** Sent only when a partial reload asks for it. */
  optional = false
  /** Left out of the first visit and loaded right after, in one request per group. */
  deferGroup: string | undefined
  /** Sent on every response, even when a partial reload did not ask for it. */
  always = false
  mergeStrategy: MergeStrategy | undefined
  matchKeys: readonly string[] = []
  onceOptions: OnceOptions | undefined

  constructor(value: Lazy<T>) {
    this.value = value
  }

  /** The client appends the new value to the one it has (lists, paginated data). */
  merge(): this {
    this.mergeStrategy = 'append'
    return this
  }

  /** The client prepends the new value. */
  prepend(): this {
    this.mergeStrategy = 'prepend'
    return this
  }

  /** The client merges nested objects and lists. */
  deepMerge(): this {
    this.mergeStrategy = 'deep'
    return this
  }

  /** Items with the same value at these keys are replaced instead of added: `matchOn('id')`. */
  matchOn(...keys: string[]): this {
    this.matchKeys = keys
    return this
  }

  /** The client keeps the value across visits and the server skips it while the client has it. */
  once(options: OnceOptions = {}): this {
    this.onceOptions = options
    return this
  }
}

/** True for a prop made by one of this module's helpers. */
export function isInertiaProp(value: unknown): value is InertiaProp<unknown, boolean> {
  return value instanceof InertiaProp
}

/**
 * A prop sent only when a partial reload asks for it (`router.reload({ only: ['users'] })`), never
 * on the first visit. Laravel's `Inertia::optional()`.
 */
export function optional<T>(callback: () => T | Promise<T>): InertiaProp<Awaited<T>, true> {
  const prop = new InertiaProp<Awaited<T>, true>(callback as () => Promise<Awaited<T>>)
  prop.optional = true
  return prop
}

/**
 * A prop left out of the first visit, which the client loads right after the page shows (one
 * request per `group`). Laravel's `Inertia::defer()`.
 */
export function defer<T>(
  callback: () => T | Promise<T>,
  group = 'default',
): InertiaProp<Awaited<T>, true> {
  const prop = new InertiaProp<Awaited<T>, true>(callback as () => Promise<Awaited<T>>)
  prop.deferGroup = group
  return prop
}

/** A prop sent on every response, partial reloads included. Laravel's `Inertia::always()`. */
export function always<T>(value: Lazy<T>): InertiaProp<Awaited<T>> {
  const prop = new InertiaProp<Awaited<T>>(value as Lazy<Awaited<T>>)
  prop.always = true
  return prop
}

/** A prop the client appends to what it has on partial reloads. Laravel's `Inertia::merge()`. */
export function merge<T>(value: Lazy<T>): InertiaProp<Awaited<T>> {
  return new InertiaProp<Awaited<T>>(value as Lazy<Awaited<T>>).merge()
}

/** A prop the client deep-merges on partial reloads. Laravel's `Inertia::deepMerge()`. */
export function deepMerge<T>(value: Lazy<T>): InertiaProp<Awaited<T>> {
  return new InertiaProp<Awaited<T>>(value as Lazy<Awaited<T>>).deepMerge()
}

/**
 * A prop the client remembers across visits (a list of plans, countries): the server resolves it
 * only while the client does not have it. Laravel's `Inertia::once()`.
 */
export function once<T>(
  callback: () => T | Promise<T>,
  options: OnceOptions = {},
): InertiaProp<Awaited<T>> {
  return new InertiaProp<Awaited<T>>(callback as () => Promise<Awaited<T>>).once(options)
}

/** What a prop resolves to on the page. */
export type ResolvedProp<V> =
  V extends InertiaProp<infer T, boolean> ? T : V extends () => infer R ? Awaited<R> : V

/** True when the page may not have the prop. */
type IsOptional<V> = V extends InertiaProp<unknown, infer Opt> ? Opt : false

/**
 * The props a page receives for a props object: functions resolved, `optional()` and `defer()`
 * props optional.
 */
export type PageProps<P> = {
  [K in keyof P as IsOptional<P[K]> extends true ? never : K]: ResolvedProp<P[K]>
} & {
  [K in keyof P as IsOptional<P[K]> extends true ? K : never]?: ResolvedProp<P[K]>
}

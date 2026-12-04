import {
  AbstractPaginator,
  CursorPaginator,
  LengthAwarePaginator,
  Paginator,
} from '@amphion/database'
import { Model } from './model.ts'

/** Marks a value `when()` / `whenLoaded()` left out. */
const MISSING: unique symbol = Symbol('amphion.resource.missing')

/** A value left out of the resource's JSON. */
export type MissingValue = typeof MISSING

function removeMissing(value: unknown): unknown {
  if (value === MISSING) return undefined
  if (Array.isArray(value)) return value.filter((item) => item !== MISSING).map(removeMissing)
  if (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value))
      if (item !== MISSING) out[key] = removeMissing(item)
    return out
  }
  return value
}

/** A resource class: `UserResource`. */
// biome-ignore lint/suspicious/noExplicitAny: resources of any value.
export type ResourceClass<T = any> = new (resource: T) => JsonResource<T>

/**
 * Shapes a model (or any value) into JSON for an API, like Laravel's API resources:
 *
 * ```ts
 * export default class UserResource extends JsonResource<User> {
 *   toArray() {
 *     return {
 *       id: this.resource.id,
 *       name: this.resource.name,
 *       posts: this.whenLoaded('posts', () => PostResource.collection(this.resource.getRelation('posts'))),
 *     }
 *   }
 * }
 *
 * return UserResource.make(user)          // { "data": { "id": 1, ... } }
 * return UserResource.collection(page)    // { "data": [...], "links": {...}, "meta": {...} }
 * ```
 *
 * A subclass defines `toArray()`, and may define `with()` for extra top-level keys (neither
 * needs `override`). Without `toArray()` the value's own JSON is used. The response is
 * wrapped in `data`, unless the class sets `static wrap = null`; nested resources never are.
 */
export class JsonResource<T = unknown> {
  /** The key the top-level JSON is wrapped in; `null` turns wrapping off. */
  static wrap: string | null = 'data'

  /** The model or value being shaped. */
  readonly resource: T
  #additional: Record<string, unknown> = {}

  constructor(resource: T) {
    this.resource = resource
  }

  /** A resource for one value: `UserResource.make(user)`. */
  static make<T, R extends JsonResource<T>>(this: new (resource: T) => R, resource: T): R {
    return new this(resource)
  }

  /** A resource for many values, or a paginator (which adds `links` and `meta`). */
  static collection<T, R extends JsonResource<T>>(
    this: new (
      resource: T,
    ) => R,
    resources: Iterable<T> | AbstractPaginator<T> | CursorPaginator<T>,
  ): ResourceCollection<T, R> {
    return new ResourceCollection<T, R>(resources, this)
  }

  /** Turns wrapping off for every resource. */
  static withoutWrapping(): void {
    JsonResource.wrap = null
  }

  /** Extra top-level keys for this response. */
  additional(data: Record<string, unknown>): this {
    this.#additional = { ...this.#additional, ...data }
    return this
  }

  /** A value only when `condition` holds; otherwise the key is left out (or `otherwise` is used). */
  when<V>(condition: unknown, value: V | (() => V), otherwise?: V | (() => V)): V | MissingValue {
    const pick = condition ? value : otherwise
    if (pick === undefined && !condition) return MISSING
    return typeof pick === 'function' ? (pick as () => V)() : (pick as V)
  }

  /** A value only when it is not null or undefined. */
  whenNotNull<V>(value: V | null | undefined): V | MissingValue {
    return value === null || value === undefined ? MISSING : value
  }

  /**
   * A relation only when it was loaded: `whenLoaded('posts')`, or shaped:
   * `whenLoaded('posts', () => PostResource.collection(...))`.
   */
  whenLoaded<V = unknown>(relation: string, value?: () => V): V | MissingValue {
    const model = this.resource
    if (!(model instanceof Model) || !model.relationLoaded(relation)) return MISSING
    return value ? value() : (model.getRelations()[relation] as V)
  }

  /** The resource's attributes, with left-out keys removed. */
  resolve(): unknown {
    const toArray = (this as { toArray?: () => unknown }).toArray
    const value =
      typeof toArray === 'function'
        ? toArray.call(this)
        : this.resource !== null &&
            typeof (this.resource as { toJSON?: unknown }).toJSON === 'function'
          ? (this.resource as { toJSON(): unknown }).toJSON()
          : this.resource
    return removeMissing(JSON.parse(JSON.stringify(value ?? null)) as unknown)
  }

  /** @internal The top-level keys besides the data. */
  topLevel(): Record<string, unknown> {
    const extra = (this as { with?: () => Record<string, unknown> }).with
    return { ...(typeof extra === 'function' ? extra.call(this) : {}), ...this.#additional }
  }

  /**
   * The JSON. `JSON.stringify` passes an empty key at the top level, where the data is wrapped;
   * a resource nested in another is not.
   */
  toJSON(key?: string): unknown {
    const data = this.resolve()
    const wrap = (this.constructor as typeof JsonResource).wrap
    if (key !== '' || wrap === null) return data
    return { [wrap]: data, ...this.topLevel() }
  }
}

/** Many resources, made by `UserResource.collection()`. */
export class ResourceCollection<T, R extends JsonResource<T>> {
  readonly collection: R[]
  readonly paginator: AbstractPaginator<T> | CursorPaginator<T> | undefined
  readonly #resourceClass: new (
    resource: T,
  ) => R
  #additional: Record<string, unknown> = {}

  constructor(
    resources: Iterable<T> | AbstractPaginator<T> | CursorPaginator<T>,
    resourceClass: new (resource: T) => R,
  ) {
    this.#resourceClass = resourceClass
    const isPaginator =
      resources instanceof AbstractPaginator || resources instanceof CursorPaginator
    this.paginator = isPaginator ? resources : undefined
    const items = isPaginator ? resources.all() : [...(resources as Iterable<T>)]
    this.collection = items.map((item) => new resourceClass(item))
  }

  /** Extra top-level keys for this response. */
  additional(data: Record<string, unknown>): this {
    this.#additional = { ...this.#additional, ...data }
    return this
  }

  /** The items' JSON. */
  resolve(): unknown[] {
    return this.collection.map((resource) => resource.resolve())
  }

  #paginationInformation(): Record<string, unknown> {
    const paginator = this.paginator
    if (paginator === undefined) return {}
    const json = paginator.toJSON() as Record<string, unknown>
    if (paginator instanceof CursorPaginator) {
      return {
        links: { first: null, last: null, prev: json.prev_page_url, next: json.next_page_url },
        meta: {
          path: json.path,
          per_page: json.per_page,
          next_cursor: json.next_cursor,
          prev_cursor: json.prev_cursor,
        },
      }
    }
    const links: Record<string, unknown> = {
      first: json.first_page_url,
      last: json.last_page_url ?? null,
      prev: json.prev_page_url,
      next: json.next_page_url,
    }
    const linkKeys = new Set([
      'data',
      'first_page_url',
      'last_page_url',
      'prev_page_url',
      'next_page_url',
    ])
    const meta = Object.fromEntries(Object.entries(json).filter(([name]) => !linkKeys.has(name)))
    return {
      links,
      meta: paginator instanceof LengthAwarePaginator || paginator instanceof Paginator ? meta : {},
    }
  }

  toJSON(key?: string): unknown {
    const data = this.resolve()
    const wrap = (this.#resourceClass as unknown as typeof JsonResource).wrap ?? 'data'
    if (key !== '') return data
    return { [wrap]: data, ...this.#paginationInformation(), ...this.#additional }
  }
}

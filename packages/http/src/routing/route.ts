import type { Constructor } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import { InvalidRouteException, RoutesCommittedException } from '../exceptions/errors.ts'
import type { MiddlewareEntry } from '../middleware/middleware.ts'
import { isClass } from '../support/is-class.ts'

/** A route handler written as a function. */
export type RouteHandler = (ctx: HttpContext) => unknown

/** The names of a class's methods. */
export type ActionName<T> = {
  [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never
}[keyof T] &
  string

/** A single-action controller: a class with a `handle()` method, like Laravel's `__invoke`. */
export type InvokableController = Constructor<{ handle(...args: never[]): unknown }>

/**
 * What a route runs: a function, a `[Controller, 'method']` pair (the method name is
 * type-checked), or a single-action controller class.
 */
export type RouteAction<C extends object = object> =
  | RouteHandler
  | readonly [Constructor<C>, ActionName<C>]
  | InvokableController

/** How a route appears in `router.toJSON()` and `route:list`. */
export interface RouteDescription {
  methods: string[]
  uri: string
  name: string | null
  action: string
  middleware: string[]
  domain: string | null
  /** The parameters in the domain and the URI, in order, for route type generation. */
  parameters: { name: string; optional: boolean }[]
}

/** The attributes a group passes on to the routes inside it. */
export interface GroupAttributes {
  /** A path prefix: `'/admin'`. */
  prefix?: string
  /** Middleware for every route in the group. */
  middleware?: MiddlewareEntry | readonly MiddlewareEntry[]
  /** A name prefix: `'admin.'`. */
  name?: string
  /** Laravel's key for the name prefix; the same as `name`. */
  as?: string
  /** A host pattern: `'{account}.example.com'`. */
  domain?: string
  /** Parameter patterns for every route in the group. */
  where?: Record<string, string>
}

/** The merged attributes of the groups a route is defined in. */
export interface GroupContext {
  prefix: string
  middleware: MiddlewareEntry[]
  namePrefix: string
  domain: string | undefined
  where: Record<string, string>
}

export const EMPTY_GROUP: GroupContext = Object.freeze({
  prefix: '',
  middleware: [],
  namePrefix: '',
  domain: undefined,
  where: {},
}) as GroupContext

/** Merges a group's attributes into the context of the groups around it. */
export function mergeGroup(outer: GroupContext, attributes: GroupAttributes): GroupContext {
  const middleware = attributes.middleware
  return {
    prefix: joinPaths(outer.prefix, attributes.prefix ?? ''),
    middleware: [
      ...outer.middleware,
      ...(middleware === undefined ? [] : Array.isArray(middleware) ? middleware : [middleware]),
    ] as MiddlewareEntry[],
    namePrefix: outer.namePrefix + (attributes.name ?? attributes.as ?? ''),
    domain: attributes.domain ?? outer.domain,
    where: { ...outer.where, ...attributes.where },
  }
}

/** Joins path pieces with single slashes: `('/admin/', '/users')` → `'/admin/users'`. */
export function joinPaths(...parts: string[]): string {
  const joined = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')
  return `/${joined}`
}

interface ParsedParameters {
  names: string[]
  fields: Record<string, string>
  optional: Set<string>
}

/** `{name}`, `{name:field}`, `{name?}`. */
export const PARAM: RegExp = /\{(\w+)(?::(\w+))?(\?)?\}/g

const PATTERNS = {
  number: '[0-9]+',
  alpha: '[a-zA-Z]+',
  alphaNumeric: '[a-zA-Z0-9]+',
  uuid: '[\\da-fA-F]{8}-[\\da-fA-F]{4}-[\\da-fA-F]{4}-[\\da-fA-F]{4}-[\\da-fA-F]{12}',
  ulid: '[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}',
} as const

/**
 * One route: its methods, URI and action, plus everything chained onto it.
 *
 * ```ts
 * Route.get('/users/{id}', [UsersController, 'show']).name('users.show').whereNumber('id')
 * ```
 */
export class Route {
  /** The HTTP methods, upper-case. `GET` routes also answer `HEAD`. */
  readonly methods: readonly string[]
  /** The full URI pattern with its group prefix: `/posts/{post}`. */
  readonly uri: string
  /** What the route runs. */
  readonly action: RouteAction
  #name: string | undefined
  readonly #namePrefix: string
  readonly #middleware: MiddlewareEntry[]
  readonly #excluded: MiddlewareEntry[] = []
  readonly #where: Record<string, string>
  #domain: string | undefined
  #parsesBody = true
  #locked = false
  #parameters: ParsedParameters | undefined

  constructor(methods: readonly string[], uri: string, action: RouteAction, group: GroupContext) {
    this.methods = methods.map((method) => method.toUpperCase())
    this.uri = joinPaths(group.prefix, uri)
    this.action = action
    this.#namePrefix = group.namePrefix
    this.#middleware = [...group.middleware]
    this.#where = { ...group.where }
    this.#domain = group.domain

    this.#parseParameters()
    validateAction(action, this.uri)
  }

  /** The parameter names in the domain and the URI, in order. */
  get parameterNames(): readonly string[] {
    return this.#parseParameters().names
  }

  /** Parameters with a custom binding key: `{post:slug}` gives `{ post: 'slug' }`. */
  get bindingFields(): Readonly<Record<string, string>> {
    return this.#parseParameters().fields
  }

  /** Parameters marked optional with `?`. */
  get optionalParameters(): ReadonlySet<string> {
    return this.#parseParameters().optional
  }

  /** Names the route (after any name prefix from its groups): `.name('posts.show')`. */
  name(name: string): this {
    this.#assertOpen()
    this.#name = (this.#name ?? this.#namePrefix) + name
    return this
  }

  /** The route's name, if it has one. */
  getName(): string | undefined {
    return this.#name
  }

  /** Adds middleware to the route. */
  middleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): this {
    this.#assertOpen()
    this.#middleware.push(...(middleware.flat() as MiddlewareEntry[]))
    return this
  }

  /** Middleware from groups or the route itself that this route should skip. */
  withoutMiddleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): this {
    this.#assertOpen()
    this.#excluded.push(...(middleware.flat() as MiddlewareEntry[]))
    return this
  }

  /** The route's middleware: its groups' first, then its own. */
  getMiddleware(): readonly MiddlewareEntry[] {
    return this.#middleware
  }

  /** The middleware the route skips. */
  getExcludedMiddleware(): readonly MiddlewareEntry[] {
    return this.#excluded
  }

  /** Restricts parameters to a regular expression (without anchors): `.where('id', '[0-9]+')`. */
  where(name: string | Record<string, string>, pattern?: string): this {
    this.#assertOpen()
    if (typeof name === 'string') {
      if (pattern === undefined) throw new TypeError(`where('${name}') needs a pattern.`)
      this.#where[name] = pattern
    } else {
      Object.assign(this.#where, name)
    }
    return this
  }

  /** Only digits. */
  whereNumber(...names: string[]): this {
    return this.#whereAll(names, PATTERNS.number)
  }

  /** Only letters. */
  whereAlpha(...names: string[]): this {
    return this.#whereAll(names, PATTERNS.alpha)
  }

  /** Only letters and digits. */
  whereAlphaNumeric(...names: string[]): this {
    return this.#whereAll(names, PATTERNS.alphaNumeric)
  }

  /** Only UUIDs. */
  whereUuid(...names: string[]): this {
    return this.#whereAll(names, PATTERNS.uuid)
  }

  /** Only ULIDs. */
  whereUlid(...names: string[]): this {
    return this.#whereAll(names, PATTERNS.ulid)
  }

  /** Only one of the given values. */
  whereIn(name: string, values: readonly string[]): this {
    return this.where(
      name,
      values.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    )
  }

  /** The parameter patterns. */
  getWheres(): Readonly<Record<string, string>> {
    return this.#where
  }

  /** Restricts the route to a host pattern: `'{account}.example.com'`. */
  domain(domain: string): this {
    this.#assertOpen()
    this.#domain = domain
    this.#parameters = undefined
    this.#parseParameters()
    return this
  }

  /** The host pattern, if any. */
  getDomain(): string | undefined {
    return this.#domain
  }

  /**
   * Leaves the request body unread, so the handler can stream it with `request.stream()` (large
   * uploads, proxies, webhooks that need the exact bytes).
   */
  withoutBodyParsing(): this {
    this.#assertOpen()
    this.#parsesBody = false
    return this
  }

  /** False when the route uses {@link withoutBodyParsing}. */
  parsesBody(): boolean {
    return this.#parsesBody
  }

  /** Called by the router once it serves requests: changes after that would be ignored. */
  lock(): void {
    this.#locked = true
  }

  /** How the route appears in `route:list`. */
  toJSON(): RouteDescription {
    return {
      methods: [...this.methods],
      uri: this.uri,
      name: this.#name ?? null,
      action: describeAction(this.action),
      middleware: this.#middleware
        .filter((entry) => !this.#excluded.includes(entry))
        .map((entry) => (typeof entry === 'string' ? entry : entry.name || 'Closure')),
      domain: this.#domain ?? null,
      parameters: this.parameterNames.map((name) => ({
        name,
        optional: this.optionalParameters.has(name),
      })),
    }
  }

  #parseParameters(): ParsedParameters {
    if (this.#parameters) return this.#parameters
    const names: string[] = []
    const fields: Record<string, string> = {}
    const optional = new Set<string>()
    for (const match of `${this.#domain ?? ''} ${this.uri}`.matchAll(PARAM)) {
      const name = match[1] as string
      if (names.includes(name)) {
        throw new InvalidRouteException(`The route ${this.uri} uses the parameter {${name}} twice.`)
      }
      names.push(name)
      if (match[2]) fields[name] = match[2]
      if (match[3]) optional.add(name)
    }
    this.#parameters = { names, fields, optional }
    return this.#parameters
  }

  #whereAll(names: string[], pattern: string): this {
    for (const name of names) this.where(name, pattern)
    return this
  }

  #assertOpen(): void {
    if (this.#locked) {
      throw new RoutesCommittedException(
        `The route ${this.uri} cannot change after the router has started.`,
      )
    }
  }
}

function validateAction(action: unknown, uri: string): void {
  if (Array.isArray(action)) {
    const [controller, method] = action as [unknown, unknown]
    if (!isClass(controller) || typeof method !== 'string') {
      throw new InvalidRouteException(`The action of ${uri} must be [Controller, 'method'].`)
    }
    if (
      typeof (controller as { prototype: Record<string, unknown> }).prototype[method] !== 'function'
    ) {
      throw new InvalidRouteException(
        `${(controller as { name: string }).name} has no method "${method}" (route ${uri}).`,
      )
    }
    return
  }
  if (isClass(action)) {
    if (typeof (action as { prototype: { handle?: unknown } }).prototype.handle !== 'function') {
      throw new InvalidRouteException(
        `${(action as { name: string }).name} has no handle() method, so it cannot be a route action (route ${uri}).`,
      )
    }
    return
  }
  if (typeof action !== 'function') {
    throw new InvalidRouteException(`The action of ${uri} must be a function or a controller.`)
  }
}

function describeAction(action: RouteAction): string {
  if (Array.isArray(action)) return `${(action[0] as { name: string }).name}@${action[1] as string}`
  if (isClass(action)) return (action as { name: string }).name
  return 'Closure'
}

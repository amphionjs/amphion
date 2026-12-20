import type { HttpContext } from '../context.ts'
import { MiddlewareNotFoundException } from '../exceptions/errors.ts'
import { isClass } from '../support/is-class.ts'
import { HandleCors } from './builtin/handle-cors.ts'
import { SecurityHeaders } from './builtin/security-headers.ts'
import { ServeStaticFiles } from './builtin/serve-static-files.ts'
import { ThrottleRequests } from './builtin/throttle-requests.ts'
import { ValidateSignature } from './builtin/validate-signature.ts'

/** Calls the next middleware (or the route), and resolves once the inner layers are done. */
export type NextFn = () => Promise<void>

/** A middleware instance: `handle(ctx, next, ...params)`, and optionally `terminate(ctx)`. */
export interface MiddlewareHandler {
  handle(ctx: HttpContext, next: NextFn, ...params: string[]): unknown
  /** Runs after the response has been sent. */
  terminate?(ctx: HttpContext): unknown
}

/** A middleware class, resolved from the container for each request. */
export type MiddlewareClass = abstract new (...args: never[]) => MiddlewareHandler

/** A middleware written as a function. */
export type MiddlewareFunction = (ctx: HttpContext, next: NextFn) => unknown

/**
 * What a middleware list accepts: a class, a function, or a name. A name is an alias or a group,
 * with optional parameters after a colon: `'throttle:60,1'`.
 */
export type MiddlewareEntry = string | MiddlewareClass | MiddlewareFunction

/** A middleware with its parameters, ready to run. */
export interface ResolvedMiddleware {
  readonly handler: MiddlewareClass | MiddlewareFunction
  readonly params: readonly string[]
}

/** Changes to the `web` or `api` group. */
export interface GroupChanges {
  append?: readonly MiddlewareEntry[]
  prepend?: readonly MiddlewareEntry[]
  remove?: readonly MiddlewareEntry[]
}

/** True when the entry is a middleware class rather than a function. */
export function isMiddlewareClass(entry: unknown): entry is MiddlewareClass {
  return isClass(entry)
}

/**
 * The app's middleware setup, like Laravel 11's `Middleware` configuration. It is what
 * `withMiddleware()` in `bootstrap/app.ts` receives:
 *
 * ```ts
 * .withMiddleware((middleware) => {
 *   middleware.append(LogRequests)
 *   middleware.web({ append: [ShareMenu] })
 *   middleware.alias({ admin: EnsureUserIsAdmin })
 * })
 * ```
 *
 * Global middleware runs on every request, before routing. The `web` and `api` groups run on the
 * routes from `routes/web.ts` and `routes/api.ts`. Aliases name a middleware so routes can use
 * it with parameters: `.middleware('admin')`.
 *
 * Out of the box, the global middleware is `HandleCors`, `SecurityHeaders` (security is on
 * by default; remove one explicitly to turn it off) and `ServeStaticFiles` (the files in
 * `public/`), and `signed` is an alias of `ValidateSignature`.
 */
export class MiddlewareConfig {
  #global: MiddlewareEntry[] = [HandleCors, SecurityHeaders, ServeStaticFiles]
  readonly #groups = new Map<string, MiddlewareEntry[]>([
    ['web', []],
    ['api', []],
  ])
  readonly #aliases = new Map<string, MiddlewareClass | MiddlewareFunction>([
    ['signed', ValidateSignature],
    ['throttle', ThrottleRequests],
  ])

  /** Adds global middleware at the end (runs last before routing). */
  append(...middleware: MiddlewareEntry[]): this {
    this.#global.push(...middleware)
    return this
  }

  /** Adds global middleware at the start (runs first). */
  prepend(...middleware: MiddlewareEntry[]): this {
    this.#global.unshift(...middleware)
    return this
  }

  /** Removes global middleware. */
  remove(...middleware: MiddlewareEntry[]): this {
    this.#global = this.#global.filter((entry) => !middleware.includes(entry))
    return this
  }

  /** Changes the `web` group. */
  web(changes: GroupChanges): this {
    return this.#change('web', changes)
  }

  /** Changes the `api` group. */
  api(changes: GroupChanges): this {
    return this.#change('api', changes)
  }

  /** Defines (or replaces) a group. Routes use it by name: `.middleware('admin-area')`. */
  group(name: string, middleware: readonly MiddlewareEntry[]): this {
    this.#groups.set(name, [...middleware])
    return this
  }

  /** Adds middleware at the end of a group. */
  appendToGroup(name: string, ...middleware: MiddlewareEntry[]): this {
    return this.#change(name, { append: middleware })
  }

  /** Adds middleware at the start of a group. */
  prependToGroup(name: string, ...middleware: MiddlewareEntry[]): this {
    return this.#change(name, { prepend: middleware })
  }

  /** Removes middleware from a group. */
  removeFromGroup(name: string, ...middleware: MiddlewareEntry[]): this {
    return this.#change(name, { remove: middleware })
  }

  /** Names middleware so routes can use them as strings, with parameters. */
  alias(aliases: Record<string, MiddlewareClass | MiddlewareFunction>): this {
    for (const [name, middleware] of Object.entries(aliases)) this.#aliases.set(name, middleware)
    return this
  }

  /** The global middleware, in order. */
  getGlobal(): readonly MiddlewareEntry[] {
    return this.#global
  }

  /** Every group by name. */
  getGroups(): ReadonlyMap<string, readonly MiddlewareEntry[]> {
    return this.#groups
  }

  /** Every alias by name. */
  getAliases(): ReadonlyMap<string, MiddlewareClass | MiddlewareFunction> {
    return this.#aliases
  }

  /**
   * Expands names into middleware: aliases with their parameters, groups recursively. The same
   * middleware with the same parameters runs once, at its first position.
   */
  resolve(entries: readonly MiddlewareEntry[]): ResolvedMiddleware[] {
    const result: ResolvedMiddleware[] = []
    const seen = new Set<string | MiddlewareClass | MiddlewareFunction>()
    const add = (entry: MiddlewareEntry, trail: readonly string[]): void => {
      if (typeof entry !== 'string') {
        if (!seen.has(entry)) {
          seen.add(entry)
          result.push({ handler: entry, params: [] })
        }
        return
      }
      const colon = entry.indexOf(':')
      const name = colon === -1 ? entry : entry.slice(0, colon)
      const params = colon === -1 ? [] : entry.slice(colon + 1).split(',')
      const group = this.#groups.get(name)
      if (group !== undefined && colon === -1) {
        if (trail.includes(name)) {
          throw new MiddlewareNotFoundException(
            `The middleware group "${name}" includes itself: ${[...trail, name].join(' -> ')}.`,
            { help: 'Remove the group from its own list.' },
          )
        }
        for (const inner of group) add(inner, [...trail, name])
        return
      }
      const handler = this.#aliases.get(name)
      if (handler === undefined) {
        throw new MiddlewareNotFoundException(`No middleware is named "${name}".`)
      }
      const key = `${name}:${params.join(',')}`
      if (seen.has(key)) return
      seen.add(key)
      result.push({ handler, params })
    }
    for (const entry of entries) add(entry, [])
    return result
  }

  #change(name: string, changes: GroupChanges): this {
    let group = this.#groups.get(name) ?? []
    if (changes.remove) group = group.filter((entry) => !changes.remove?.includes(entry))
    if (changes.prepend) group = [...changes.prepend, ...group]
    if (changes.append) group = [...group, ...changes.append]
    this.#groups.set(name, group)
    return this
  }
}

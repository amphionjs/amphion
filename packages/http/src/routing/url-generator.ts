import {
  type ConfigPath,
  type ConfigRepository,
  type Container,
  parseDuration,
  RequestContext,
} from '@amphion/core'
import qs from 'qs'
import type { Duration } from '../config.ts'
import { HttpContext } from '../context.ts'
import {
  InvalidRouteException,
  MissingRouteParameterException,
  RouteNotDefinedException,
} from '../exceptions/errors.ts'
import type { Request } from '../request/request.ts'
import { verifierFrom } from '../support/encryption.ts'
import { PARAM, type Route } from './route.ts'
import type { Router } from './router.ts'

/**
 * Route parameters for URL generation: an object by name (extra keys become the query string),
 * a list in URI order, or one value for a route with one parameter. A value may be any object
 * with `getRouteKey()`, such as a model.
 */
export type RouteParameters =
  | Record<string, unknown>
  | readonly unknown[]
  | string
  | number
  | { getRouteKey(): unknown }

/** The value of one route parameter: a string, a number, or a model (`getRouteKey()`). */
export type RouteParameterValue = string | number | { getRouteKey(): unknown }

/**
 * The parameters of a typed route, as `route:types` writes them: the named parameters (extra
 * keys become the query string), a list in URI order, or a single value.
 */
export type TypedRouteParameters<P extends object> =
  | (P & Record<string, unknown>)
  | readonly RouteParameterValue[]
  | RouteParameterValue

/**
 * Typed route names and parameters. `node lyre.ts route:types` writes `types/routes.ts`, which
 * augments it; while it is empty, any name is accepted.
 *
 * ```ts
 * declare module '@amphion/http' {
 *   interface RouteRegistry {
 *     'posts.show': TypedRouteParameters<{ post: RouteParameterValue }>
 *   }
 * }
 * ```
 */
// biome-ignore lint/suspicious/noEmptyInterface: filled in by declaration merging
export interface RouteRegistry {}

/** A route name: any string until {@link RouteRegistry} is filled in. */
export type RouteName = keyof RouteRegistry extends never ? string : keyof RouteRegistry & string

/** The parameters of a named route: its {@link RouteRegistry} entry, once declared. */
export type RouteParametersFor<N extends string> = N extends keyof RouteRegistry
  ? RouteRegistry[N]
  : RouteParameters

/** Options for {@link UrlGenerator.signedRoute}. */
export interface SignedUrlOptions {
  /** How long the URL works: milliseconds or a duration such as `'7d'`. Default: forever. */
  expiresIn?: Duration
  /** `true` (the default) signs the host too; `false` signs only the path and query. */
  absolute?: boolean
  /** The scheme and host to use instead of the request's (see {@link RouteUrlOptions.root}). */
  root?: string
}

/** Options for {@link UrlGenerator.hasValidSignature}. */
export interface SignatureCheckOptions {
  /** Must match how the URL was made. Default: `true`. */
  absolute?: boolean
  /** Query parameters added after signing that the check ignores (such as tracking tags). */
  ignoreQuery?: readonly string[]
}

/** Options for {@link UrlGenerator.route}. */
export interface RouteUrlOptions {
  /** `true` (the default) for `https://host/path`, `false` for `/path`. */
  absolute?: boolean
  /**
   * The scheme and host to use instead of the request's, such as `app.url` for links sent by
   * email: the request's `Host` header is chosen by the client.
   */
  root?: string
}

/**
 * Makes URLs to paths and named routes, like Laravel's `UrlGenerator` (`url()` and `route()`).
 * Inside a request, absolute URLs use the request's scheme and host; elsewhere they use the
 * `app.url` config value.
 */
export class UrlGenerator {
  readonly #router: Router
  readonly #config: ConfigRepository
  readonly #container: Container | undefined

  constructor(router: Router, config: ConfigRepository, container?: Container) {
    this.#container = container
    this.#router = router
    this.#config = config
  }

  /** The URL to a named route: `route('posts.show', { post: 1 })`. */
  route<N extends RouteName>(
    name: N,
    parameters?: RouteParametersFor<N>,
    options: RouteUrlOptions = {},
  ): string {
    const route = this.#router.getByName(name)
    if (!route) throw new RouteNotDefinedException(`Route [${name}] not defined.`)
    return this.toRoute(route, (parameters ?? {}) as RouteParameters, options)
  }

  /** The URL to a route object. */
  toRoute(route: Route, parameters: RouteParameters = {}, options: RouteUrlOptions = {}): string {
    const values = normalizeParameters(route, parameters)
    const used = new Set<string>()
    const fill = (template: string, encode: (value: string) => string): string =>
      template.replace(PARAM, (_match, name: string, _field: string | undefined, optional) => {
        const value = values[name]
        if (value === undefined || value === null || value === '') {
          if (optional) return ''
          throw new MissingRouteParameterException(
            `Missing required parameter for [Route: ${route.getName() ?? route.uri}] [URI: ${route.uri}] [Missing parameter: ${name}].`,
          )
        }
        used.add(name)
        return encode(routeKey(value, route.bindingFields[name]))
      })

    const domain = route.getDomain()
    const host = domain === undefined ? undefined : fill(domain, (value) => value)
    let path = fill(route.uri, encodeURIComponent).replace(/\/+$/, '') || '/'
    path = path.replace(/\/{2,}/g, '/')

    const extra: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(values)) {
      if (!used.has(key) && !route.parameterNames.includes(key)) extra[key] = value
    }
    const query = qs.stringify(extra)
    const relative = query === '' ? path : `${path}?${query}`

    if (options.absolute === false && host === undefined) return relative
    const root = options.root === undefined ? this.root() : options.root.replace(/\/+$/, '')
    if (host === undefined) return root + relative
    const scheme = root.slice(0, root.indexOf('://'))
    return `${scheme}://${host}${relative}`
  }

  // Signed URLs ------------------------------------------------------------------------------

  /**
   * A URL to a named route with a signature, like Laravel's `URL::signedRoute()`. Nobody can
   * change its parameters without breaking the signature, so it can carry an id safely (an
   * unsubscribe link, an email verification link). With `expiresIn`, it stops working after
   * that time. Check it with the `signed` middleware or `request.hasValidSignature()`.
   *
   * ```ts
   * url().signedRoute('unsubscribe', { user: 1 }, { expiresIn: '7d' })
   * ```
   */
  signedRoute<N extends RouteName>(
    name: N,
    parameters?: RouteParametersFor<N>,
    options: SignedUrlOptions = {},
  ): string {
    const route = this.#router.getByName(name)
    if (!route) throw new RouteNotDefinedException(`Route [${name}] not defined.`)
    const values = { ...normalizeParameters(route, (parameters ?? {}) as RouteParameters) }
    for (const reserved of ['signature', 'expires']) {
      if (reserved in values) {
        throw new InvalidRouteException(
          `"${reserved}" is a reserved parameter when generating signed routes.`,
        )
      }
    }
    if (options.expiresIn !== undefined) {
      values.expires = Math.floor((Date.now() + parseDuration(options.expiresIn)) / 1000)
    }
    const url = this.toRoute(route, values, {
      absolute: options.absolute ?? true,
      ...(options.root === undefined ? {} : { root: options.root }),
    })
    const signature = this.#verifier().signature(url)
    return `${url}${url.includes('?') ? '&' : '?'}signature=${signature}`
  }

  /** A signed URL that expires: Laravel's `URL::temporarySignedRoute()`. */
  temporarySignedRoute<N extends RouteName>(
    name: N,
    expiresIn: Duration,
    parameters?: RouteParametersFor<N>,
    options: Omit<SignedUrlOptions, 'expiresIn'> = {},
  ): string {
    // The parameters were typed by this method's signature; checking them again against
    // every route name makes TypeScript give up on apps with many routes.
    return this.signedRoute(name, parameters as never, { ...options, expiresIn })
  }

  /**
   * True when the request's URL carries a valid signature that has not expired. Use
   * `{ absolute: false }` for URLs made with `absolute: false`.
   */
  hasValidSignature(request: Request, options: SignatureCheckOptions = {}): boolean {
    return this.hasCorrectSignature(request, options) && this.signatureHasNotExpired(request)
  }

  /** True when the signature matches the URL, whatever its expiry. */
  hasCorrectSignature(request: Request, options: SignatureCheckOptions = {}): boolean {
    const signature = request.query('signature')
    if (typeof signature !== 'string' || signature === '') return false
    const query = { ...request.query() }
    delete query.signature
    for (const key of options.ignoreQuery ?? []) delete query[key]
    const search = qs.stringify(query)
    const base = options.absolute === false ? request.pathname() : request.url()
    return this.#verifier().check(search === '' ? base : `${base}?${search}`, signature)
  }

  /** True when the URL has no `expires`, or it is still in the future. */
  signatureHasNotExpired(request: Request): boolean {
    const expires = request.query('expires')
    if (expires === undefined) return true
    const seconds = Number(expires)
    return Number.isInteger(seconds) && Date.now() / 1000 < seconds
  }

  #verifier() {
    if (!this.#container) {
      throw new TypeError(
        'This UrlGenerator was created without a container, so it cannot sign URLs.',
      )
    }
    return verifierFrom(this.#container, 'Signed URLs')
  }

  /** An absolute URL to a path in this app: `to('/posts', { page: 2 })`. */
  to(path: string, query: Record<string, unknown> = {}): string {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path
    const search = qs.stringify(query)
    const clean = `/${path.replace(/^\/+/, '')}`
    return this.root() + (search === '' ? clean : `${clean}?${search}`)
  }

  /** The current request's URL without the query string. */
  current(): string {
    const ctx = currentContext()
    return ctx ? ctx.request.url() : this.root()
  }

  /** The current request's URL with the query string. */
  full(): string {
    const ctx = currentContext()
    return ctx ? ctx.request.fullUrl() : this.root()
  }

  /**
   * The previous URL, like Laravel's `url()->previous()`: the `Referer` header, else the last
   * page of the session, when it is in this app; otherwise `fallback` (or the root).
   */
  previous(fallback?: string): string {
    const ctx = currentContext()
    const previous = ctx?.response.redirect().previous()
    if (previous !== undefined) return previous.startsWith('/') ? this.root() + previous : previous
    return fallback === undefined ? this.root() : this.to(fallback)
  }

  /** `scheme://host[:port]`: from the current request, else `app.url`, else `http://localhost`. */
  root(): string {
    const ctx = currentContext()
    if (ctx) return ctx.request.root()
    const configured = this.#config.get('app.url' as ConfigPath)
    return typeof configured === 'string' && configured !== ''
      ? configured.replace(/\/+$/, '')
      : 'http://localhost'
  }
}

function currentContext(): HttpContext | undefined {
  return RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
}

function normalizeParameters(route: Route, parameters: RouteParameters): Record<string, unknown> {
  if (Array.isArray(parameters)) {
    const named: Record<string, unknown> = {}
    route.parameterNames.forEach((name, index) => {
      if (index < parameters.length) named[name] = parameters[index]
    })
    return named
  }
  if (
    typeof parameters !== 'object' ||
    parameters === null ||
    typeof (parameters as { getRouteKey?: unknown }).getRouteKey === 'function'
  ) {
    const first = route.parameterNames[0]
    return first === undefined ? {} : { [first]: parameters }
  }
  return parameters as Record<string, unknown>
}

function routeKey(value: unknown, field: string | undefined): string {
  if (value !== null && typeof value === 'object') {
    if (field !== undefined && field in value)
      return String((value as Record<string, unknown>)[field])
    const getRouteKey = (value as { getRouteKey?: () => unknown }).getRouteKey
    if (typeof getRouteKey === 'function') return String(getRouteKey.call(value))
  }
  return String(value)
}

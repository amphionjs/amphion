import { ApplicationBuilder, type Container } from '@amphion/core'
import type { Exceptions } from './exceptions/handler.ts'
import { MiddlewareConfig } from './middleware/middleware.ts'
import type { Router } from './routing/router.ts'

/**
 * Loads routes. Usually an import of a route file, `() => import('#routes/web.ts')`, which
 * defines routes through the `Route` facade; it may also define them on the router it receives.
 */
export type RouteLoader = (router: Router) => unknown

/** Options for `withRouting()`, like Laravel 11's. */
export interface RoutingOptions {
  /** Routes for browsers, in the `web` middleware group. */
  web?: RouteLoader
  /** Routes for API clients, in the `api` group, under {@link apiPrefix}. */
  api?: RouteLoader
  /** The prefix of the API routes. Default: `'/api'`. */
  apiPrefix?: string
  /** A health check path, such as `'/up'`, that answers 200 while the app runs. */
  health?: string
  /** Runs after the route files, to define more routes in code. */
  then?: (router: Router) => unknown
}

/** What `withRouting()`, `withMiddleware()` and `withExceptions()` collected. */
export class HttpSetup {
  routing: RoutingOptions = {}
  readonly middleware: MiddlewareConfig = new MiddlewareConfig()
  readonly exceptions: ((exceptions: Exceptions) => void)[] = []
  /** The app's `withMiddleware()` callbacks, applied by {@link applyMiddleware}. */
  readonly middlewareCallbacks: ((middleware: MiddlewareConfig) => void)[] = []
  #applied = false

  /**
   * Applies the app's `withMiddleware()` callbacks, once. `HttpServiceProvider` calls it when
   * the app starts booting: after every provider's `register()`, so the app's changes come after
   * the ones packages make (the session's `web` middleware, for example) and can remove them, as
   * in Laravel; and before any `boot()`, so boot code sees the app's middleware.
   */
  applyMiddleware(): void {
    if (this.#applied) return
    this.#applied = true
    for (const configure of this.middlewareCallbacks) configure(this.middleware)
  }
}

/** The app's {@link HttpSetup}, created on first use. */
export function httpSetup(container: Container): HttpSetup {
  if (!container.bound(HttpSetup)) container.instance(HttpSetup, new HttpSetup())
  return container.make(HttpSetup)
}

declare module '@amphion/core' {
  interface ApplicationBuilder {
    /**
     * Where the app's routes are, like Laravel 11's `withRouting()`:
     *
     * ```ts
     * .withRouting({
     *   web: () => import('#routes/web.ts'),
     *   api: () => import('#routes/api.ts'),
     *   health: '/up',
     * })
     * ```
     */
    withRouting(options: RoutingOptions): this
    /**
     * Changes the middleware setup, like Laravel 11's `withMiddleware()`:
     *
     * ```ts
     * .withMiddleware((middleware) => {
     *   middleware.alias({ admin: EnsureUserIsAdmin })
     * })
     * ```
     */
    withMiddleware(configure: (middleware: MiddlewareConfig) => void): this
    /**
     * Changes how errors are reported and rendered, like Laravel 11's `withExceptions()`:
     *
     * ```ts
     * .withExceptions((exceptions) => {
     *   exceptions.dontReport(PaymentDeclined)
     *   exceptions.render(PaymentDeclined, (error, { response }) => response.status(402).json({}))
     * })
     * ```
     */
    withExceptions(configure: (exceptions: Exceptions) => void): this
  }
}

ApplicationBuilder.macro(
  'withRouting',
  function (this: ApplicationBuilder, options: RoutingOptions) {
    return this.onCreate((app) => {
      httpSetup(app).routing = options
    })
  },
)

ApplicationBuilder.macro(
  'withMiddleware',
  function (this: ApplicationBuilder, configure: (middleware: MiddlewareConfig) => void) {
    return this.onCreate((app) => {
      httpSetup(app).middlewareCallbacks.push(configure)
    })
  },
)

ApplicationBuilder.macro(
  'withExceptions',
  function (this: ApplicationBuilder, configure: (exceptions: Exceptions) => void) {
    return this.onCreate((app) => {
      httpSetup(app).exceptions.push(configure)
    })
  },
)

import { Application, type BindingKey } from '@amphion/core'
import { HttpNotRegisteredException } from '../exceptions/errors.ts'
import { Router } from './router.ts'
import {
  type RouteName,
  type RouteParametersFor,
  type RouteUrlOptions,
  UrlGenerator,
} from './url-generator.ts'

function resolveFromApp<T>(key: BindingKey<T>, what: string): T {
  const app = Application.getInstance()
  if (!app?.bound(key)) {
    throw new HttpNotRegisteredException(
      `${what} is not available: the HTTP layer is not registered.`,
    )
  }
  return app.make(key)
}

/**
 * The application's router, like Laravel's `Route` facade. Route files use it:
 *
 * ```ts
 * // routes/web.ts
 * import { Route } from '@amphion/http'
 *
 * Route.get('/', () => 'Hello')
 * ```
 *
 * Each access forwards to the `Router` bound in the current application.
 */
export const Route: Router = new Proxy({} as Router, {
  get(_target, property) {
    const router = resolveFromApp(Router, 'Route')
    const value = Reflect.get(router, property, router) as unknown
    return typeof value === 'function' ? value.bind(router) : value
  },
})

/**
 * The URL to a named route, like Laravel's `route()` helper. Absolute by default.
 *
 * ```ts
 * route('posts.show', { post: 1 }) // https://example.com/posts/1
 * route('posts.index', { page: 2 }, { absolute: false }) // /posts?page=2
 * ```
 */
export function route<N extends RouteName>(
  name: N,
  parameters?: RouteParametersFor<N>,
  options?: RouteUrlOptions,
): string {
  // The parameters were typed by this method's signature; checking them again against
  // every route name makes TypeScript give up on apps with many routes.
  return resolveFromApp(UrlGenerator, 'route()').route(name, parameters as never, options)
}

/**
 * Laravel's `url()` helper: with a path, an absolute URL in this app; without one, the
 * {@link UrlGenerator} (`url().current()`, `url().to('/x')`).
 *
 * Amphion has no `URL` facade, because it would hide the global `URL` class in every file that
 * imports it.
 */
export function url(): UrlGenerator
export function url(path: string, query?: Record<string, unknown>): string
export function url(path?: string, query?: Record<string, unknown>): UrlGenerator | string {
  const generator = resolveFromApp(UrlGenerator, 'url()')
  return path === undefined ? generator : generator.to(path, query)
}

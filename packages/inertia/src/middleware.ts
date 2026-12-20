import type { HttpContext, NextFn } from '@amphion/http'
import { sessionOf } from '@amphion/session'
import type { InertiaRequest } from './inertia.ts'
import { always } from './props.ts'

type WithInertia = HttpContext & { inertia: InertiaRequest }

/**
 * Laravel's `HandleInertiaRequests`: extend it in `app/Http/Middleware`, add it to the `web`
 * group, and override what you need.
 *
 * ```ts
 * export default class HandleInertiaRequests extends BaseHandleInertiaRequests {
 *   rootView = 'app'
 *   override async share(ctx: HttpContext) {
 *     return { ...(await super.share(ctx)), auth: { user: await ctx.auth.user() } }
 *   }
 * }
 * ```
 *
 * It shares `errors` (the session's validation errors, first message per field) on every
 * response, answers a stale asset version with `409` (the client reloads the page), and turns a
 * `302` after `PUT`, `PATCH` or `DELETE` into `303`, so the browser follows it with `GET`.
 */
export class HandleInertiaRequests {
  /** The root view, under `resources/views/`. */
  rootView = 'app'

  /**
   * The asset version. The client reloads the whole page when it changes. Default: a hash of
   * Vite's build manifest.
   */
  version(ctx: HttpContext): string | undefined {
    void ctx
    return undefined
  }

  /** The props every page gets. Call `super.share(ctx)` to keep `errors`. */
  share(ctx: HttpContext): Record<string, unknown> | Promise<Record<string, unknown>> {
    return { errors: always(() => validationErrors(ctx)) }
  }

  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const inertia = (ctx as WithInertia).inertia
    inertia.setRootView(this.rootView)
    const version = this.version(ctx)
    if (version !== undefined) inertia.setVersion(version)
    inertia.share(await this.share(ctx))

    const { request, response } = ctx
    if (inertia.isInertia() && request.method() === 'GET') {
      const sent = request.header('x-inertia-version') ?? ''
      const current = inertia.getVersion()
      if (sent !== current) {
        // The assets changed: the client reloads the page, and the flash data survives it.
        sessionOf(ctx)?.reflash()
        response
          .status(409)
          .header('x-inertia-location', request.fullUrl())
          .header('x-inertia-version', current)
          .send(undefined)
        return
      }
    }

    await next()

    if (!inertia.isInertia()) return
    const status = response.statusCode
    const location = response.getHeader('location')
    if (status === 302 && ['PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      response.status(303)
    }
    // A redirect to a URL with a #fragment: the client visits it itself to keep the fragment.
    if (
      (status === 302 || status === 303) &&
      typeof location === 'string' &&
      location.includes('#')
    ) {
      response.status(409).removeHeader('location').header('x-inertia-redirect', location)
    }
  }
}

/**
 * The session's validation errors for the page, as Laravel's adapter shares them: the first
 * message per field; the default bag under the name in `X-Inertia-Error-Bag` when the form named
 * one; other bags under their own names.
 */
export function validationErrors(ctx: HttpContext): Record<string, unknown> {
  const session = sessionOf(ctx)
  if (session === undefined) return {}
  const bags = session.get('errors') as Record<string, Record<string, string[]>> | undefined
  if (bags === undefined || typeof bags !== 'object') return {}
  const first = (bag: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(bag).map(([field, messages]) => [field, messages[0] ?? '']))
  const named = ctx.request.header('x-inertia-error-bag')
  if (bags.default !== undefined) {
    return named ? { [named]: first(bags.default) } : first(bags.default)
  }
  return Object.fromEntries(Object.entries(bags).map(([name, bag]) => [name, first(bag)]))
}

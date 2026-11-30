import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Container } from '@amphion/core'
import type { ResolvedHttpConfig } from './config.ts'
import { Request } from './request/request.ts'
import { Response } from './response/response.ts'
import type { Route } from './routing/route.ts'
import type { TrustFunction } from './support/proxy.ts'

/** Route parameters by name. Bound parameters (`Route.model()`) hold the resolved value. */
// biome-ignore lint/suspicious/noExplicitAny: params are strings until a binding replaces them
export type RouteParams = Record<string, any>

/**
 * Everything about one request: the request, the response being built, the matched route and
 * its parameters. Route handlers and middleware receive it, and it can be injected anywhere
 * inside the request with `static inject = [HttpContext]` or `resolve(HttpContext)`.
 *
 * ```ts
 * Route.get('/posts/{post}', ({ params, response }) => response.json({ id: params.post }))
 * ```
 *
 * Packages add members with {@link HttpContext.getter} and type them by augmentation.
 */
export class HttpContext {
  /**
   * Adds a lazily computed member, the way packages attach `session` or `auth`:
   *
   * ```ts
   * declare module '@amphion/http' {
   *   interface HttpContext { session: Session }
   * }
   * HttpContext.getter('session', (ctx) => new Session(ctx), { singleton: true })
   * ```
   *
   * With `singleton`, the value is computed once per request.
   */
  static getter<T>(
    name: string,
    compute: (ctx: HttpContext) => T,
    options: { singleton?: boolean } = {},
  ): void {
    if (name in HttpContext.prototype) {
      throw new TypeError(`HttpContext already has a member named "${name}".`)
    }
    Object.defineProperty(HttpContext.prototype, name, {
      configurable: true,
      enumerable: false,
      get(this: HttpContext): T {
        const value = compute(this)
        if (options.singleton) {
          Object.defineProperty(this, name, { value, configurable: true, enumerable: false })
        }
        return value
      },
    })
  }

  /** The request id: a new UUID, or `X-Request-Id` from a trusted proxy. */
  readonly id: string
  /** The incoming request. */
  readonly request: Request
  /** The response being built. */
  readonly response: Response
  /** The container the request runs in (the application). */
  readonly container: Container
  /** The route that matched, once the router has matched one. */
  route: Route | undefined = undefined
  /** The route parameters. Bound parameters hold their resolved value. */
  params: RouteParams = {}

  constructor(
    id: string,
    raw: { request: IncomingMessage; response: ServerResponse },
    container: Container,
    config: ResolvedHttpConfig,
    trust: TrustFunction,
  ) {
    this.id = id
    this.container = container
    this.request = new Request(raw.request, this, config, trust)
    this.response = new Response(raw.response, this, config)
  }
}

import { parseDuration } from '@amphion/core'
import type { Duration } from '../../config.ts'
import type { HttpContext } from '../../context.ts'
import { InvalidCorsConfigException } from '../../exceptions/errors.ts'
import type { NextFn } from '../middleware.ts'

/**
 * The `config/cors.ts` file. Cross-origin requests are **refused by default**: no origin is
 * allowed until you list it, unlike Laravel, whose default allows every origin.
 *
 * ```ts
 * // config/cors.ts
 * import { defineCorsConfig } from '@amphion/http'
 *
 * export default defineCorsConfig({
 *   paths: ['api/*'],
 *   allowedOrigins: ['https://app.example.com'],
 *   supportsCredentials: true,
 * })
 * ```
 */
export interface CorsConfig {
  /** Paths that answer cross-origin requests, as in `request.is()`. Default: `['api/*']`. */
  paths?: readonly string[]
  /** Exact origins, such as `https://app.example.com`. `'*'` allows any. Default: none. */
  allowedOrigins?: readonly string[]
  /** Origins matching one of these patterns are allowed too. */
  allowedOriginsPatterns?: readonly RegExp[]
  /** Default: `['*']`, every method the preflight asks for. */
  allowedMethods?: readonly string[]
  /** Default: `['*']`, every header the preflight asks for. */
  allowedHeaders?: readonly string[]
  /** Response headers scripts may read. Default: none. */
  exposedHeaders?: readonly string[]
  /** How long browsers may cache a preflight. Default: none. */
  maxAge?: Duration
  /** Allow cookies and `Authorization` on cross-origin requests. Default: `false`. */
  supportsCredentials?: boolean
}

/** Types a `config/cors.ts` file. */
export function defineCorsConfig(config: CorsConfig): CorsConfig {
  return config
}

/**
 * Answers CORS preflight requests and adds CORS headers to cross-origin responses, like
 * Laravel's `HandleCors`. It runs as global middleware, so preflights never reach the router.
 * Requests from origins that are not allowed get no CORS headers, so the browser blocks them.
 */
export class HandleCors {
  readonly #paths: readonly string[]
  readonly #origins: ReadonlySet<string>
  readonly #anyOrigin: boolean
  readonly #patterns: readonly RegExp[]
  readonly #methods: readonly string[] | undefined
  readonly #headers: readonly string[] | undefined
  readonly #exposed: string
  readonly #maxAge: string | undefined
  readonly #credentials: boolean

  constructor(config: CorsConfig = {}) {
    this.#paths = config.paths ?? ['api/*']
    const origins = config.allowedOrigins ?? []
    this.#anyOrigin = origins.includes('*')
    this.#origins = new Set(origins.map((origin) => origin.toLowerCase()))
    this.#patterns = config.allowedOriginsPatterns ?? []
    this.#credentials = config.supportsCredentials ?? false
    if (this.#anyOrigin && this.#credentials) {
      throw new InvalidCorsConfigException(
        'config/cors.ts allows every origin ("*") together with credentials.',
        {
          help: 'List the origins that may send credentials in allowedOrigins. Browsers refuse "*" with credentials, and allowing every origin would let any site act as your users.',
        },
      )
    }
    const methods = config.allowedMethods ?? ['*']
    this.#methods = methods.includes('*')
      ? undefined
      : methods.map((method) => method.toUpperCase())
    const headers = config.allowedHeaders ?? ['*']
    this.#headers = headers.includes('*') ? undefined : headers
    this.#exposed = (config.exposedHeaders ?? []).join(', ')
    this.#maxAge =
      config.maxAge === undefined
        ? undefined
        : String(Math.floor(parseDuration(config.maxAge) / 1000))
  }

  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const { request, response } = ctx
    const origin = request.header('origin')
    if (origin === undefined || !request.is(...this.#paths)) {
      await next()
      return
    }

    const allowed = this.#allows(origin)
    if (request.raw.method === 'OPTIONS' && request.hasHeader('access-control-request-method')) {
      response.appendHeader('vary', 'Origin')
      response.appendHeader('vary', 'Access-Control-Request-Method')
      response.appendHeader('vary', 'Access-Control-Request-Headers')
      if (allowed) {
        this.#allowOrigin(ctx, origin)
        response.header(
          'access-control-allow-methods',
          this.#methods?.join(', ') ?? String(request.header('access-control-request-method')),
        )
        const requested = request.header('access-control-request-headers')
        const headers = this.#headers?.join(', ') ?? requested
        if (headers) response.header('access-control-allow-headers', headers)
        if (this.#maxAge !== undefined) response.header('access-control-max-age', this.#maxAge)
      }
      response.noContent()
      return
    }

    await next()
    if (!this.#anyOrigin) response.appendHeader('vary', 'Origin')
    if (!allowed) return
    this.#allowOrigin(ctx, origin)
    if (this.#exposed !== '') response.header('access-control-expose-headers', this.#exposed)
  }

  #allows(origin: string): boolean {
    if (this.#anyOrigin) return true
    if (this.#origins.has(origin.toLowerCase())) return true
    return this.#patterns.some((pattern) => pattern.test(origin))
  }

  #allowOrigin({ response }: HttpContext, origin: string): void {
    response.header('access-control-allow-origin', this.#anyOrigin ? '*' : origin)
    if (this.#credentials) response.header('access-control-allow-credentials', 'true')
  }
}

import { timingSafeEqual } from 'node:crypto'
import { Application, type ConfigPath } from '@amphion/core'
import { Encrypter } from '@amphion/encryption'
import { type HttpContext, httpSetup, MiddlewareConfig, type NextFn } from '@amphion/http'
import { TokenMismatchException } from '../errors.ts'
import { SessionManager } from '../manager.ts'
import { sessionOf } from '../request-session.ts'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** The cookie scripts read the CSRF token from (Axios and others send it back as `X-XSRF-TOKEN`). */
export const XSRF_COOKIE = 'XSRF-TOKEN'

/** CSRF options, set with `middleware.validateCsrfTokens()`. */
export interface CsrfOptions {
  /** Paths that skip the check, with `*` wildcards: `['stripe/*', 'webhooks/github']`. */
  except?: readonly string[]
  /** Send the `XSRF-TOKEN` cookie for scripts. Default `true`. */
  xsrfCookie?: boolean
}

const options = new WeakMap<MiddlewareConfig, CsrfOptions>()

declare module '@amphion/http' {
  interface MiddlewareConfig {
    /**
     * Changes the CSRF check, like Laravel 11's `validateCsrfTokens()`:
     *
     * ```ts
     * .withMiddleware((middleware) => {
     *   middleware.validateCsrfTokens({ except: ['stripe/*'] })
     * })
     * ```
     */
    validateCsrfTokens(options: CsrfOptions): this
  }
}

if (!Object.hasOwn(MiddlewareConfig.prototype, 'validateCsrfTokens')) {
  Object.defineProperty(MiddlewareConfig.prototype, 'validateCsrfTokens', {
    configurable: true,
    writable: true,
    enumerable: false,
    value(this: MiddlewareConfig, changes: CsrfOptions) {
      options.set(this, { ...options.get(this), ...changes })
      return this
    },
  })
}

/**
 * Protects forms against cross-site request forgery, like Laravel's `ValidateCsrfToken`. It runs
 * in the `web` group, after `StartSession`. A `POST`, `PUT`, `PATCH` or `DELETE` is refused with
 * 419 unless:
 *
 * 1. the browser does not say it came from another site (`Sec-Fetch-Site: cross-site`, or an
 *    `Origin` header for another host), and
 * 2. it carries the session's token: the `_token` field (`csrfField()`), the `X-CSRF-TOKEN`
 *    header, or the `X-XSRF-TOKEN` header that scripts copy from the `XSRF-TOKEN` cookie.
 *
 * The header check stops most forged requests cheaply; the token covers older browsers. Tokens
 * are compared in constant time.
 */
export class ValidateCsrfToken {
  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const session = sessionOf(ctx)
    const settings = settingsFor(ctx)
    if (
      !READ_METHODS.has(ctx.request.method()) &&
      !excepted(ctx, settings.except ?? []) &&
      (session === undefined || crossSite(ctx) || !tokensMatch(ctx, session.token()))
    ) {
      throw new TokenMismatchException()
    }
    await next()
    // Read the token after the route: logging in or out gives the session a new one.
    if (session !== undefined && settings.xsrfCookie !== false) {
      ctx.response.cookie(XSRF_COOKIE, session.token(), {
        ...ctx.container.make(SessionManager).cookieOptions(),
        httpOnly: false,
      })
    }
  }
}

function settingsFor(ctx: HttpContext): CsrfOptions {
  const container = ctx.container
  if (!(container instanceof Application)) return {}
  return options.get(httpSetup(container).middleware) ?? {}
}

function excepted(ctx: HttpContext, except: readonly string[]): boolean {
  return except.length > 0 && ctx.request.is(...except.map((path) => path.replace(/^\/+/, '')))
}

/**
 * True when the browser says the request came from another site. Browsers that send
 * `Sec-Fetch-Site` are believed; it does not depend on the `Host` a proxy passes on. Older
 * browsers are judged by `Origin`, which must name this host or `app.url`'s.
 */
function crossSite(ctx: HttpContext): boolean {
  const { request } = ctx
  const site = request.header('sec-fetch-site')
  if (site !== undefined) return site === 'cross-site'
  const origin = request.header('origin')
  // `Origin: null` comes from privacy-sensitive contexts; the token still decides.
  if (origin === undefined || origin === 'null') return false
  let host: string
  try {
    host = new URL(origin).host
  } catch {
    return true
  }
  // Hosts, not schemes: behind a proxy that ends TLS, the app may see http.
  return !allowedHosts(ctx).includes(host)
}

function allowedHosts(ctx: HttpContext): string[] {
  const hosts = [hostOf(ctx.request.root())]
  const container = ctx.container
  if (container instanceof Application) {
    const configured: unknown = container.config.get('app.url' as ConfigPath)
    if (typeof configured === 'string' && configured !== '') hosts.push(hostOf(configured))
  }
  return hosts.filter((host) => host !== '')
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function tokensMatch(ctx: HttpContext, expected: string): boolean {
  const given = tokenFrom(ctx)
  if (given === undefined) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function tokenFrom(ctx: HttpContext): string | undefined {
  const { request } = ctx
  const field = request.input('_token')
  if (typeof field === 'string' && field !== '') return field
  const header = request.header('x-csrf-token')
  if (header !== undefined && header !== '') return header
  const xsrf = request.header('x-xsrf-token')
  if (xsrf === undefined || xsrf === '' || !ctx.container.bound(Encrypter)) return undefined
  try {
    const value = ctx.container.make(Encrypter).decrypt(xsrf, { purpose: `cookie:${XSRF_COOKIE}` })
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

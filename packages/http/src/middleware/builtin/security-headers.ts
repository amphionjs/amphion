import type { ResolvedHttpConfig } from '../../config.ts'
import type { HttpContext } from '../../context.ts'
import type { NextFn } from '../middleware.ts'

const HEADERS = {
  contentSecurityPolicy: 'content-security-policy',
  frameOptions: 'x-frame-options',
  contentTypeOptions: 'x-content-type-options',
  referrerPolicy: 'referrer-policy',
  crossOriginOpenerPolicy: 'cross-origin-opener-policy',
  crossOriginResourcePolicy: 'cross-origin-resource-policy',
} as const

/**
 * Adds security headers to every response: a Content Security Policy, `X-Frame-Options`,
 * `X-Content-Type-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, and HSTS on HTTPS
 * requests in production. Values come from `headers` in `config/http.ts`; a header the route
 * already set is kept. It runs as global middleware; remove it with
 * `middleware.remove(SecurityHeaders)`.
 */
export class SecurityHeaders {
  readonly #headers: readonly (readonly [string, string])[]
  readonly #hsts: string | false
  readonly #production: boolean

  constructor(config: ResolvedHttpConfig['headers'], production: boolean) {
    this.#headers = Object.entries(HEADERS).flatMap(([key, header]) => {
      const value = config[key as keyof typeof HEADERS]
      return value === false ? [] : [[header, value] as const]
    })
    this.#hsts = config.strictTransportSecurity
    this.#production = production
  }

  async handle({ request, response }: HttpContext, next: NextFn): Promise<void> {
    await next()
    for (const [name, value] of this.#headers) {
      if (!response.hasHeader(name)) response.header(name, value)
    }
    if (
      this.#hsts !== false &&
      this.#production &&
      request.secure() &&
      !response.hasHeader('strict-transport-security')
    ) {
      response.header('strict-transport-security', this.#hsts)
    }
  }
}

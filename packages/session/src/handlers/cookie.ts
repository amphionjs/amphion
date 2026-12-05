import { type CookieOptions, CookieTooLargeException, type HttpContext } from '@amphion/http'
import { SessionTooLargeException } from '../errors.ts'
import type { SessionData, SessionHandler } from './handler.ts'

interface CookiePayload {
  id: string
  data: SessionData
  /** When the data stops being valid (Unix milliseconds), whatever the browser does. */
  expires: number
}

/**
 * Keeps the session data in an encrypted cookie next to the session cookie, like Laravel's
 * `cookie` driver. Nothing is stored on the server, but the data travels with every request,
 * so it must stay small (about 4 KB) and the session cannot be ended from the server.
 *
 * The data is bound to the session id, so `regenerate()` and `invalidate()` drop it, and it
 * carries its own expiry, so an old cookie stops working after `lifetime` even with
 * `expireOnClose` (a browser cookie without an expiry).
 */
export class CookieSessionHandler implements SessionHandler {
  readonly #ctx: HttpContext
  readonly #name: string
  readonly #options: CookieOptions
  readonly #lifetime: number

  constructor(ctx: HttpContext, name: string, options: CookieOptions, lifetime: number) {
    this.#ctx = ctx
    this.#name = `${name}_data`
    this.#options = options
    this.#lifetime = lifetime
  }

  async read(id: string): Promise<SessionData | undefined> {
    const payload = this.#ctx.request.cookie<CookiePayload>(this.#name)
    if (
      payload === undefined ||
      payload.id !== id ||
      typeof payload.data !== 'object' ||
      payload.data === null ||
      typeof payload.expires !== 'number' ||
      payload.expires <= Date.now()
    ) {
      return undefined
    }
    return payload.data
  }

  async write(id: string, data: SessionData): Promise<void> {
    try {
      const payload: CookiePayload = { id, data, expires: Date.now() + this.#lifetime }
      this.#ctx.response.cookie(this.#name, payload, this.#options)
    } catch (error) {
      if (error instanceof CookieTooLargeException) {
        throw new SessionTooLargeException('The session data does not fit in a cookie.', {
          cause: error,
        })
      }
      throw error
    }
  }

  async destroy(): Promise<void> {
    this.#ctx.response.clearCookie(this.#name, {
      path: this.#options.path,
      domain: this.#options.domain,
    })
  }

  async gc(): Promise<void> {
    // The browser drops expired cookies, and the encrypted value expires with them.
  }
}

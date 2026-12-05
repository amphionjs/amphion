import type { HttpContext } from '../context.ts'
import { UnsafeRedirectException } from '../exceptions/errors.ts'
import { currentSession, sessionPreviousUrl } from '../routing/keys.ts'
import { type RouteName, type RouteParametersFor, UrlGenerator } from '../routing/url-generator.ts'
import type { Response } from './response.ts'

/**
 * Builds redirects, like Laravel's `Redirector`. Each method sets the status and `Location` on
 * the response and returns it, so a handler can `return response.redirect().route('home')`.
 *
 * `to()` and `back()` only send users to this app. Use `away()` for another site.
 */
export class Redirector {
  readonly #response: Response
  readonly #ctx: HttpContext

  constructor(response: Response, ctx: HttpContext) {
    this.#response = response
    this.#ctx = ctx
  }

  /**
   * Redirects to a path or URL in this app. A URL on another host throws `E_UNSAFE_REDIRECT`,
   * so a redirect built from user input cannot send users elsewhere.
   */
  to(url: string, status = 302): Response {
    const target = this.#local(url)
    if (target === undefined) {
      throw new UnsafeRedirectException(`Refusing to redirect to another host: ${url}`)
    }
    return this.#send(target, status)
  }

  /** Redirects to a named route. */
  route<N extends RouteName>(name: N, parameters?: RouteParametersFor<N>, status = 302): Response {
    // The parameters were typed by this method's signature; checking them again against
    // every route name makes TypeScript give up on apps with many routes.
    const url = this.#ctx.container.make(UrlGenerator).route(name, parameters as never)
    return this.#send(url, status)
  }

  /**
   * Redirects to the previous page when it is in this app, otherwise to `fallback`. The previous
   * page is the `Referer` header, or the last page of the session (`@amphion/session`).
   */
  back(status = 302, fallback = '/'): Response {
    const target = this.previous()
    return this.#send(target ?? this.#local(fallback) ?? '/', status)
  }

  /** @internal The previous URL when it is in this app: the `Referer`, else the session's. */
  previous(): string | undefined {
    for (const url of [this.#ctx.request.header('referer'), sessionPreviousUrl()]) {
      const target = url === undefined ? undefined : this.#local(url)
      if (target !== undefined) return target
    }
    return undefined
  }

  /**
   * Redirects to the login page (or any path), remembering the page the guest wanted, like
   * Laravel's `redirect()->guest()`. After login, `intended()` goes back there. The page is
   * remembered only for full page loads (GET, not JSON) on routes with a session.
   */
  guest(path: string, status = 302): Response {
    const request = this.#ctx.request
    const session = currentSession()
    if (session !== undefined && request.isMethod('GET') && !request.expectsJson()) {
      session.put('url.intended', request.fullUrl())
    }
    return this.to(path, status)
  }

  /**
   * Redirects to the page a guest wanted before logging in (`guest()`), or to `fallback`, like
   * Laravel's `redirect()->intended()`.
   */
  intended(fallback = '/', status = 302): Response {
    const intended = currentSession()?.pull<unknown>('url.intended')
    const target = typeof intended === 'string' ? this.#local(intended) : undefined
    return this.#send(target ?? this.#local(fallback) ?? '/', status)
  }

  /**
   * The page `intended()` would go to, without redirecting, like Laravel's `getIntendedUrl()`:
   * the remembered URL when it is in this app, else `fallback`. For pages that redirect in the
   * browser (a passkey login answers JSON with the URL).
   */
  getIntendedUrl(fallback = '/'): string {
    const intended = currentSession()?.pull<unknown>('url.intended')
    const target = typeof intended === 'string' ? this.#local(intended) : undefined
    return target ?? this.#local(fallback) ?? '/'
  }

  /** Remembers a URL for `intended()`. */
  setIntendedUrl(url: string): this {
    currentSession()?.put('url.intended', url)
    return this
  }

  /** Redirects to the current URL, keeping the query string. */
  refresh(status = 302): Response {
    return this.#send(this.#ctx.request.fullUrl(), status)
  }

  /** Redirects to any URL, including other sites. Never pass user input here unchecked. */
  away(url: string, status = 302): Response {
    return this.#send(url, status)
  }

  #send(url: string, status: number): Response {
    return this.#response.status(status).header('location', url).send(undefined)
  }

  /** The URL when it points into this app (a path, or an absolute URL on this host). */
  #local(url: string): string | undefined {
    // Browsers read `//evil.com`, `/\evil.com` and `\evil.com` as other hosts, and drop tabs and
    // newlines first (`/\t/evil.com`), so control characters are refused outright.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
    if (/[\x00-\x1f\x7f]/.test(url) || /^[/\\]{2}/.test(url) || url.startsWith('\\')) {
      return undefined
    }
    if (url.startsWith('/')) return url
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return `/${url}`
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return undefined
    }
    const root = this.#ctx.request.root()
    return parsed.origin === new URL(root).origin ? parsed.href : undefined
  }
}

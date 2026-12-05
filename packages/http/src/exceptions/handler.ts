import { createHash, randomBytes } from 'node:crypto'
import { STATUS_CODES } from 'node:http'
import { Application, type ConfigPath } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import { redact } from '../support/redact.ts'
import { HttpException } from './http-exception.ts'

/**
 * The CSP directives that do not fall back to `default-src`, for pages the framework renders: no
 * forms, no `<base>`, and framing by this site only, like the app's own pages. Without them, a
 * page with `default-src 'none'` could be framed by any site (ZAP rule 10055).
 */
export const NO_FALLBACK_DIRECTIVES: string =
  "base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

/** An error class, for matching thrown values with `instanceof`. */
export type ErrorClass<E = unknown> = abstract new (...args: never[]) => E

/** Reports an error. Return `false` to stop the default logging. */
export type ReportCallback<E = unknown> = (error: E, ctx: HttpContext | undefined) => unknown

/**
 * Renders an error. Return a value to send it (a string as HTML, an object as JSON), return
 * `ctx.response` after changing it, or return `undefined` to let the next renderer try.
 */
export type RenderCallback<E = unknown> = (error: E, ctx: HttpContext) => unknown

interface Matcher<C> {
  type: ErrorClass | undefined
  callback: C
}

/**
 * Turns errors into responses and reports the ones worth logging, like Laravel's exception
 * handler. Configure it with `withExceptions()` in `bootstrap/app.ts`; to change it further,
 * extend it and bind the subclass: `this.app.singleton(ExceptionHandler, Handler)`.
 *
 * - The status is the error's `status` from 400 to 599 (an `Exception` from core, an
 *   `HttpException`, or anything with a numeric `status`); everything else is a 500.
 * - An error with its own `render(ctx)` or `report()` method uses it.
 * - JSON clients (`request.expectsJson()`, or `shouldRenderJsonWhen()`) get `{ message, code }`;
 *   browsers get an HTML page.
 * - A 500 never shows its message or stack trace unless `app.debug` is on outside production;
 *   it shows the request id instead. In debug mode, browsers get Youch's page with source frames.
 * - Only 5xx errors are reported, as one log line with the request id, method and path. Error
 *   properties are never printed, so a secret stored on an error cannot reach the log.
 */
export class ExceptionHandler {
  static inject: readonly [typeof Application] = [Application] as const
  readonly app: Application
  readonly #dontReport: ErrorClass[] = []
  readonly #reportables: Matcher<ReportCallback>[] = []
  readonly #renderables: Matcher<RenderCallback>[] = []
  #jsonWhen: ((ctx: HttpContext, error: unknown) => boolean) | undefined

  constructor(app: Application) {
    this.app = app
  }

  // Configuration ------------------------------------------------------------------------------

  /** Errors of these classes are never reported. */
  dontReport(...types: ErrorClass[]): this {
    this.#dontReport.push(...types)
    return this
  }

  /** Adds a report callback, for every error or for one class. */
  reportable<E>(type: ErrorClass<E>, callback: ReportCallback<E>): this
  reportable(callback: ReportCallback): this
  reportable(typeOrCallback: ErrorClass | ReportCallback, callback?: ReportCallback): this {
    this.#reportables.push(matcher(typeOrCallback, callback))
    return this
  }

  /** Adds a render callback, for every error or for one class. The first answer wins. */
  renderable<E>(type: ErrorClass<E>, callback: RenderCallback<E>): this
  renderable(callback: RenderCallback): this
  renderable(typeOrCallback: ErrorClass | RenderCallback, callback?: RenderCallback): this {
    this.#renderables.push(matcher(typeOrCallback, callback))
    return this
  }

  /** Decides when errors render as JSON, for example for every `api/*` path. */
  shouldRenderJsonWhen(callback: (ctx: HttpContext, error: unknown) => boolean): this {
    this.#jsonWhen = callback
    return this
  }

  // Reporting --------------------------------------------------------------------------------

  /** True when an error should be reported: a 5xx that is not in `dontReport`. */
  shouldReport(error: unknown): boolean {
    if (statusOf(error) < 500) return false
    return !this.#dontReport.some((type) => error instanceof type)
  }

  /**
   * Reports an error: its own `report()` (unless that returns `false`), then the report
   * callbacks (any of which can return `false` to stop), then the log.
   */
  report(error: unknown, ctx?: HttpContext): void {
    if (!this.shouldReport(error)) return
    // As in Laravel, an error's own report() handles it, unless it returns false.
    const own = (error as { report?: unknown } | null)?.report
    if (typeof own === 'function' && own.call(error) !== false) return
    for (const { type, callback } of this.#reportables) {
      if (type !== undefined && !(error instanceof type)) continue
      const result = callback(error, ctx)
      if (result instanceof Promise) result.catch((failure: unknown) => this.log(failure))
      if (result === false) return
    }
    this.log(error, ctx)
  }

  /** Writes an error to stderr: one line with the request, then the stack and its causes. */
  log(error: unknown, ctx?: HttpContext): void {
    console.error(formatError(error, ctx))
  }

  // Rendering --------------------------------------------------------------------------------

  /** Writes the error response into `ctx.response`. */
  async render(error: unknown, ctx: HttpContext): Promise<void> {
    const response = ctx.response
    const own = (error as { render?: unknown } | null)?.render
    if (typeof own === 'function') {
      const result: unknown = await own.call(error, ctx)
      if (result !== undefined && result !== response) response.send(result)
      return
    }
    for (const { type, callback } of this.#renderables) {
      if (type !== undefined && !(error instanceof type)) continue
      const result = await callback(error, ctx)
      if (result === undefined) continue
      if (result !== response) response.send(result)
      return
    }

    const status = statusOf(error)
    response.status(status)
    if (error instanceof HttpException) response.withHeaders(error.headers)

    const debug = this.debug()
    const hidden = status >= 500 && !debug
    const message = hidden ? 'Server Error' : messageOf(error, status)
    const code = hidden ? undefined : (error as { code?: unknown } | null)?.code

    if (this.shouldRenderJson(ctx, error)) {
      const body: Record<string, unknown> = { message }
      if (typeof code === 'string') body.code = code
      if (status >= 500) body.requestId = ctx.id
      if (debug && error instanceof Error) {
        body.exception = error.name
        body.stack = error.stack?.split('\n').map((line) => line.trim())
      }
      response.json(body)
      return
    }
    if (debug && status >= 500) {
      await this.#renderDebugPage(error, ctx)
      return
    }
    const nonce = randomBytes(16).toString('base64')
    response.header(
      'content-security-policy',
      `default-src 'none'; style-src 'nonce-${nonce}'; ${NO_FALLBACK_DIRECTIVES}`,
    )
    response.send(htmlPage(status, message, status >= 500 ? ctx.id : undefined, nonce))
  }

  /** True when the error should render as JSON. */
  shouldRenderJson(ctx: HttpContext, error: unknown): boolean {
    return this.#jsonWhen?.(ctx, error) ?? ctx.request.expectsJson()
  }

  /** True when errors may show their details: `app.debug` is on and the app is not in production. */
  debug(): boolean {
    // Read as unknown: once an app types its config, get() returns the app's own value types.
    const debug: unknown = this.app.config.get('app.debug' as ConfigPath)
    return debug === true && !this.app.isProduction()
  }

  /** Youch's error page, loaded only when needed, under a CSP that allows only its own code. */
  async #renderDebugPage(error: unknown, ctx: HttpContext): Promise<void> {
    const { Youch } = await import('youch')
    const nonce = randomBytes(16).toString('base64')
    const request = ctx.request
    const html = await new Youch().toHTML(error, {
      cspNonce: nonce,
      request: {
        url: request.fullUrl(),
        method: request.method(),
        headers: redact(request.headers() as Record<string, string | string[] | undefined>),
      },
    })
    // Inline handlers (the copy button) are allowed by their exact hash, nothing else.
    const handlers = new Set(
      [...html.matchAll(/\son[a-z]+="([^"]*)"/g)].map(
        (match) =>
          `'sha256-${createHash('sha256')
            .update(match[1] as string)
            .digest('base64')}'`,
      ),
    )
    const scripts = [
      `'nonce-${nonce}'`,
      ...(handlers.size > 0 ? ["'unsafe-hashes'", ...handlers] : []),
    ]
    ctx.response.header(
      'content-security-policy',
      `default-src 'none'; script-src ${scripts.join(' ')}; style-src 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; ${NO_FALLBACK_DIRECTIVES}`,
    )
    ctx.response.send(html)
  }
}

/**
 * The `withExceptions()` API, like Laravel 11's `Exceptions` object. It forwards to the
 * {@link ExceptionHandler}.
 *
 * ```ts
 * .withExceptions((exceptions) => {
 *   exceptions.dontReport(PaymentDeclined)
 *   exceptions.report(PaymentDeclined, (error) => metrics.increment('declined'))
 *   exceptions.render(PaymentDeclined, (error, { response }) => response.status(402).json({ ... }))
 *   exceptions.shouldRenderJsonWhen((ctx) => ctx.request.is('api/*'))
 * })
 * ```
 */
export class Exceptions {
  /** The handler being configured. */
  readonly handler: ExceptionHandler

  constructor(handler: ExceptionHandler) {
    this.handler = handler
  }

  /** Errors of these classes are never reported. */
  dontReport(...types: ErrorClass[]): this {
    this.handler.dontReport(...types)
    return this
  }

  /** Reports errors (of one class) your way. Return `false` to skip the default log line. */
  report<E>(type: ErrorClass<E>, callback: ReportCallback<E>): this
  report(callback: ReportCallback): this
  report(typeOrCallback: ErrorClass | ReportCallback, callback?: ReportCallback): this {
    if (callback === undefined) this.handler.reportable(typeOrCallback as ReportCallback)
    else this.handler.reportable(typeOrCallback as ErrorClass, callback)
    return this
  }

  /** Renders errors (of one class) your way. Return `undefined` to fall back to the default. */
  render<E>(type: ErrorClass<E>, callback: RenderCallback<E>): this
  render(callback: RenderCallback): this
  render(typeOrCallback: ErrorClass | RenderCallback, callback?: RenderCallback): this {
    if (callback === undefined) this.handler.renderable(typeOrCallback as RenderCallback)
    else this.handler.renderable(typeOrCallback as ErrorClass, callback)
    return this
  }

  /** Decides when errors render as JSON. */
  shouldRenderJsonWhen(callback: (ctx: HttpContext, error: unknown) => boolean): this {
    this.handler.shouldRenderJsonWhen(callback)
    return this
  }
}

function matcher<C>(typeOrCallback: ErrorClass | C, callback: C | undefined): Matcher<C> {
  return callback === undefined
    ? { type: undefined, callback: typeOrCallback as C }
    : { type: typeOrCallback as ErrorClass, callback }
}

/** The HTTP status for an error: its own `status` from 400 to 599, otherwise 500. */
export function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500
}

/**
 * A log entry for an error: the request on the first line, then the stack (or the value), then
 * each `cause`. Only the message and stack are printed, never the error's other properties.
 */
export function formatError(error: unknown, ctx?: HttpContext): string {
  const where = ctx ? ` [request ${ctx.id}] ${ctx.request.method()} ${ctx.request.pathname()}` : ''
  const lines = [`Unhandled error${where}`]
  let current: unknown = error
  for (let depth = 0; current !== undefined && depth < 5; depth++) {
    const text =
      current instanceof Error
        ? (current.stack ?? `${current.name}: ${current.message}`)
        : String(current)
    lines.push(depth === 0 ? text : `Caused by: ${text}`)
    current = current instanceof Error ? current.cause : undefined
  }
  return lines.join('\n')
}

function messageOf(error: unknown, status: number): string {
  const message = error instanceof Error ? error.message : undefined
  return message || STATUS_CODES[status] || 'Error'
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function htmlPage(
  status: number,
  message: string,
  requestId: string | undefined,
  nonce: string,
): string {
  const title = `${status} ${STATUS_CODES[status] ?? 'Error'}`
  const id = requestId ? `<p class="id">Request id: <code>${escapeHtml(requestId)}</code></p>` : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style nonce="${nonce}">body{font-family:system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#1f2937;background:#f9fafb}main{max-width:48rem;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:.25rem 0}.id{color:#6b7280;font-size:.875rem}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
${id}
</main>
</body>
</html>
`
}

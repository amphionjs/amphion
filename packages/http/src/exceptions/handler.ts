import { STATUS_CODES } from 'node:http'
import { Application, type ConfigPath } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import { HttpException } from './http-exception.ts'

interface Renderable {
  render(ctx: HttpContext): unknown
}

interface Reportable {
  report(): unknown
}

/**
 * Turns errors into responses and reports the ones worth logging, like Laravel's exception
 * handler.
 *
 * - The status comes from the error's `status` (an `Exception` from core, an `HttpException`, or
 *   anything with a numeric `status` from 400 to 599); everything else is a 500.
 * - An error with its own `render(ctx)` or `report()` method uses it.
 * - JSON clients (`request.expectsJson()`) get `{ message, code }`; browsers get an HTML page.
 * - A 500 never shows its message or stack trace unless `app.debug` is on outside production.
 *   It shows the request id instead, which matches the `X-Request-Id` header and the log.
 */
export class ExceptionHandler {
  static inject: readonly [typeof Application] = [Application] as const
  readonly app: Application

  constructor(app: Application) {
    this.app = app
  }

  /** True when an error should be reported (logged). Client errors (4xx) are not. */
  shouldReport(error: unknown): boolean {
    return statusOf(error) >= 500
  }

  /** Logs an error, or calls its own `report()`. */
  report(error: unknown, ctx?: HttpContext): void {
    if (!this.shouldReport(error)) return
    if (typeof (error as Partial<Reportable> | null)?.report === 'function') {
      ;(error as Reportable).report()
      return
    }
    const id = ctx ? ` [request ${ctx.id}]` : ''
    console.error(`Unhandled error${id}:`, error)
  }

  /** Writes the error response into `ctx.response`. */
  async render(error: unknown, ctx: HttpContext): Promise<void> {
    const response = ctx.response
    if (typeof (error as Partial<Renderable> | null)?.render === 'function') {
      const result = await (error as Renderable).render(ctx)
      if (result !== undefined && result !== ctx.response) response.send(result)
      return
    }

    const status = statusOf(error)
    response.status(status)
    if (error instanceof HttpException) response.withHeaders(error.headers)

    const debug = this.debug()
    const hidden = status >= 500 && !debug
    const message = hidden ? 'Server Error' : messageOf(error, status)
    const code = hidden ? undefined : (error as { code?: unknown }).code

    if (ctx.request.expectsJson()) {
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
    response.send(
      htmlPage(status, message, status >= 500 ? ctx.id : undefined, debug ? error : undefined),
    )
  }

  /** True when errors may show their details: `app.debug` is on and the app is not in production. */
  debug(): boolean {
    // Read as unknown: once an app types its config, get() returns the app's own value types.
    const debug: unknown = this.app.config.get('app.debug' as ConfigPath)
    return debug === true && !this.app.isProduction()
  }
}

/** The HTTP status for an error: its own `status` from 400 to 599, otherwise 500. */
export function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500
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
  error: unknown,
): string {
  const title = `${status} ${STATUS_CODES[status] ?? 'Error'}`
  const id = requestId ? `<p class="id">Request id: <code>${escapeHtml(requestId)}</code></p>` : ''
  const stack = error instanceof Error && error.stack ? `<pre>${escapeHtml(error.stack)}</pre>` : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#1f2937;background:#f9fafb}main{max-width:48rem;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:.25rem 0}.id{color:#6b7280;font-size:.875rem}pre{overflow:auto;background:#111827;color:#f9fafb;padding:1rem;font-size:.8rem}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
${id}${stack}
</main>
</body>
</html>
`
}

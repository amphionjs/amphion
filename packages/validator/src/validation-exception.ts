import { STATUS_CODES } from 'node:http'
import { Exception } from '@amphion/core'
import { ExceptionHandler, type HttpContext } from '@amphion/http'
import { currentTranslator } from './messages.ts'

/** Error messages by field, with dot paths for nested fields: `{ 'items.0.name': ['...'] }`. */
export type ErrorBag = Record<string, string[]>

/** Renders a validation error for a browser. Returns `false` to fall back to the error page. */
export type BrowserRenderer = (error: ValidationException, ctx: HttpContext) => boolean

/**
 * The input did not pass validation (422), like Laravel's `ValidationException`. It renders
 * itself: JSON clients get Laravel's shape, `{ message, errors }`. Browsers are redirected back
 * with the errors and the old input when the route has a session (`@amphion/session`), and get
 * a page that lists the errors otherwise.
 */
export class ValidationException extends Exception {
  static override status = 422
  static override code: string | undefined = 'E_VALIDATION_ERROR'

  /**
   * How browsers get the error. `@amphion/session` sets it to redirect back with the errors and
   * the old input.
   */
  static browserRenderer: BrowserRenderer | undefined = undefined

  /** The messages by field. */
  readonly errors: ErrorBag
  /** The error bag the messages are flashed under, for pages with several forms. */
  errorBag = 'default'
  /** Where to send the browser instead of back, like Laravel's `redirectTo`. */
  redirectTo: string | undefined = undefined

  constructor(errors: ErrorBag) {
    // A failed validation is an answer, not a bug: it is never reported, so its stack trace is
    // never read. Skipping it makes rejecting input about 3 µs faster.
    const limit = Error.stackTraceLimit
    Error.stackTraceLimit = 0
    try {
      super(summary(errors))
    } finally {
      Error.stackTraceLimit = limit
    }
    this.errors = errors
  }

  /** Renders the 422 response. The exception handler calls it. */
  render(ctx: HttpContext): void {
    const { response } = ctx
    response.status(422)
    // Ask the exception handler, so the app's shouldRenderJsonWhen() applies here too.
    if (ctx.container.make(ExceptionHandler).shouldRenderJson(ctx, this)) {
      response.json({ message: this.message, errors: this.errors })
      return
    }
    if (ValidationException.browserRenderer?.(this, ctx)) return
    response.header(
      'content-security-policy',
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    )
    response.send(errorPage(this.errors))
  }
}

/**
 * Laravel's message: the first error, then "(and N more errors)". Both English phrases are keys
 * of the app's `lang/<locale>.json` when `@amphion/translation` is installed.
 */
function summary(errors: ErrorBag): string {
  const translator = currentTranslator()
  const messages = Object.values(errors).flat()
  const first =
    messages[0] ??
    translator?.translate('The given data was invalid.', {}) ??
    'The given data was invalid.'
  const more = messages.length - 1
  if (more <= 0) return first
  const key = more === 1 ? '(and {count} more error)' : '(and {count} more errors)'
  const tail = translator?.translate(key, { count: more }) ?? key.replace('{count}', String(more))
  return `${first} ${tail}`
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function errorPage(errors: ErrorBag): string {
  const items = Object.entries(errors)
    .flatMap(([field, messages]) =>
      messages.map(
        (message) => `<li><code>${escapeHtml(field)}</code>: ${escapeHtml(message)}</li>`,
      ),
    )
    .join('\n')
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>422 ${STATUS_CODES[422]}</title></head>
<body>
<h1>422 ${STATUS_CODES[422]}</h1>
<p>The given data was invalid.</p>
<ul>
${items}
</ul>
</body>
</html>
`
}

import { STATUS_CODES } from 'node:http'
import { Exception } from '@amphion/core'
import { ExceptionHandler, type HttpContext } from '@amphion/http'

/** Error messages by field, with dot paths for nested fields: `{ 'items.0.name': ['...'] }`. */
export type ErrorBag = Record<string, string[]>

/**
 * The input did not pass validation (422), like Laravel's `ValidationException`. It renders
 * itself: JSON clients get Laravel's shape, `{ message, errors }`; browsers get a page that lists
 * the errors. Redirecting back with the errors and the old input needs sessions (Phase 5).
 */
export class ValidationException extends Exception {
  static override status = 422
  static override code: string | undefined = 'E_VALIDATION_ERROR'

  /** The messages by field. */
  readonly errors: ErrorBag

  constructor(errors: ErrorBag) {
    super(summary(errors))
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
    response.header('content-security-policy', "default-src 'none'")
    response.send(errorPage(this.errors))
  }
}

/** Laravel's message: the first error, then "(and N more errors)". */
function summary(errors: ErrorBag): string {
  const messages = Object.values(errors).flat()
  const first = messages[0] ?? 'The given data was invalid.'
  const more = messages.length - 1
  if (more <= 0) return first
  return `${first} (and ${more} more error${more === 1 ? '' : 's'})`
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

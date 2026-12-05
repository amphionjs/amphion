import { RequestContext } from '@amphion/core'
import { type HttpContext, type NextFn, PREVIOUS_URL_KEY, SESSION_KEY } from '@amphion/http'
import { SessionManager } from '../manager.ts'
import { attachSession } from '../request-session.ts'

/**
 * Starts the session before the route and saves it after, like Laravel's `StartSession`. It
 * runs in the `web` group. It also records the current page for `redirect().back()` and sends
 * the session cookie (encrypted, `HttpOnly`, `SameSite=Lax`, `Secure` in production).
 *
 * The session is saved even when the route failed, so flashed errors reach the next page.
 */
export class StartSession {
  static inject: readonly [typeof SessionManager] = [SessionManager]
  readonly #manager: SessionManager

  constructor(manager: SessionManager) {
    this.#manager = manager
  }

  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const session = this.#manager.build(ctx)
    await session.start()
    attachSession(ctx, session)
    const scope = RequestContext.get()?.data
    scope?.set(PREVIOUS_URL_KEY, () => session.previousUrl())
    scope?.set(SESSION_KEY, session)
    await this.#manager.collectGarbage(session.getHandler())

    await next()

    if (shouldRecordUrl(ctx)) session.setPreviousUrl(ctx.request.fullUrl())
    await session.save()
    // After save(): regenerate() may have changed the id during the request.
    ctx.response.cookie(session.getName(), session.getId(), this.#manager.cookieOptions())
  }
}

/** Laravel records full page loads only: GET, not AJAX, not a prefetch, with a matched route. */
function shouldRecordUrl(ctx: HttpContext): boolean {
  const { request } = ctx
  if (!request.isMethod('GET') || request.ajax() || ctx.route === undefined) return false
  const purpose = request.header('sec-purpose') ?? request.header('purpose')
  return purpose === undefined || !purpose.includes('prefetch')
}

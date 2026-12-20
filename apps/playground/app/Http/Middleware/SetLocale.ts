import { app } from '@amphion/core'
import type { HttpContext, NextFn } from '@amphion/http'

/**
 * Picks the visitor's language: the one they chose (kept in the session), else the best match
 * of the browser's `Accept-Language`, else the app's default. It changes only this request.
 */
export default class SetLocale {
  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const available = app().config.get('app.locales')
    const chosen = ctx.session.get<string | null>('locale', null)
    const locale =
      chosen !== null && available.includes(chosen)
        ? chosen
        : ctx.request.getPreferredLanguage(available)
    if (locale !== undefined) app().setLocale(locale)
    await next()
  }
}

import { app } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { HandleInertiaRequests as Middleware } from '@amphion/inertia'
import { Lang } from '@amphion/translation'
import type User from '#app/Models/User.ts'

/** The props every page gets: the user, the flash message, the language and the UI strings. */
export default class HandleInertiaRequests extends Middleware {
  override rootView = 'app'

  override async share(ctx: HttpContext) {
    return {
      ...(await super.share(ctx)),
      auth: async () => {
        const user = (await ctx.auth.user()) as User | undefined
        return { user: user === undefined ? null : { name: user.name, email: user.email } }
      },
      flash: () => ({ status: ctx.session.get<string | null>('status', null) }),
      locale: app().getLocale(),
      locales: app().config.get('app.locales'),
      // The strings of the layout and every page, in this request's language.
      t: Lang.group('ui'),
    }
  }
}

/** What every page receives from share(). */
export interface SharedProps {
  errors: Record<string, string>
  auth: { user: { name: string; email: string } | null }
  flash: { status: string | null }
  locale: string
  locales: readonly string[]
  t: UiStrings
}

/** lang/en/ui.json: the playground's own strings. */
export type UiStrings = typeof import('../../../lang/en/ui.json')

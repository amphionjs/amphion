import { verifyEmail } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import type User from '#app/Models/User.ts'

/** Email verification, like Laravel Breeze's verification controllers. */
export default class EmailVerificationController {
  /** The page users without a verified email land on. */
  async notice(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (user.hasVerifiedEmail()) return ctx.response.redirect().intended('/dashboard')
    return inertia('Auth/VerifyEmail', { intro: __('ui.verify.intro', { email: user.email }) })
  }

  /** The signed link from the email. */
  async verify(ctx: HttpContext) {
    await verifyEmail(ctx)
    return ctx.response
      .redirect()
      .intended('/dashboard')
      .with('status', __('Your email is verified.'))
  }

  async send(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (user.hasVerifiedEmail()) return ctx.response.redirect().to('/dashboard')
    await user.sendEmailVerificationNotification()
    return ctx.response
      .redirect()
      .back()
      .with('status', __('A new verification link has been sent.'))
  }
}

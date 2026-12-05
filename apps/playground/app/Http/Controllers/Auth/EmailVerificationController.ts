import { verifyEmail } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import type User from '#app/Models/User.ts'
import { html } from '#app/Support/html.ts'
import { form, page } from '#app/Support/layout.ts'

/** Email verification, like Laravel Breeze's verification controllers. */
export default class EmailVerificationController {
  /** The page users without a verified email land on. */
  async notice(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (user.hasVerifiedEmail()) return ctx.response.redirect().intended('/dashboard')
    return page(
      ctx,
      'Verify your email',
      html`<p>We sent a link to <strong>${user.email}</strong>. Click it to finish signing up.</p>
${form('/email/verification-notification', html`<button>Send the link again</button>`)}`,
    )
  }

  /** The signed link from the email. */
  async verify(ctx: HttpContext) {
    await verifyEmail(ctx)
    return ctx.response.redirect().intended('/dashboard').with('status', 'Your email is verified.')
  }

  async send(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (user.hasVerifiedEmail()) return ctx.response.redirect().to('/dashboard')
    await user.sendEmailVerificationNotification()
    return ctx.response.redirect().back().with('status', 'A new verification link has been sent.')
  }
}

import { Password } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { v } from '@amphion/validator'

/** Asking for a password reset link, like Laravel Breeze's PasswordResetLinkController. */
export default class PasswordResetLinkController {
  create() {
    return inertia('Auth/ForgotPassword')
  }

  async store(ctx: HttpContext) {
    const { email } = await ctx.request.validate(v.object({ email: v.string().email() }))
    await Password.sendResetLink({ email: email.toLowerCase() })
    // The same answer whatever happened, so the form does not tell who has an account.
    return ctx.response
      .redirect()
      .back()
      .with('status', __('If that email has an account, we have sent it a password reset link.'))
  }
}

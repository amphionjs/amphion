import { Password } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { vine } from '@amphion/validator'
import { html } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** Asking for a password reset link, like Laravel Breeze's PasswordResetLinkController. */
export default class PasswordResetLinkController {
  async create(ctx: HttpContext) {
    return page(
      ctx,
      'Forgot your password?',
      html`<p>Tell us your email and we will send you a link to choose a new password.</p>
${form('/forgot-password', html`${field(ctx, 'email', 'Email', { type: 'email', autocomplete: 'username' })}<button>Email the link</button>`)}`,
    )
  }

  async store(ctx: HttpContext) {
    const { email } = await ctx.request.validate(vine.object({ email: vine.string().email() }))
    await Password.sendResetLink({ email: email.toLowerCase() })
    // The same answer whatever happened, so the form does not tell who has an account.
    return ctx.response
      .redirect()
      .back()
      .with('status', 'If that email has an account, we have sent it a password reset link.')
  }
}

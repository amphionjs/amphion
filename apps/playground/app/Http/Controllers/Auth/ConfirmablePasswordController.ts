import type { HttpContext } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import type User from '#app/Models/User.ts'
import { html } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** Asking for the password again before sensitive pages (the `password.confirm` middleware). */
export default class ConfirmablePasswordController {
  async show(ctx: HttpContext) {
    return page(
      ctx,
      'Confirm your password',
      html`<p>This page changes how you log in. Please confirm your password first.</p>
${form('/confirm-password', html`${field(ctx, 'password', 'Password', { type: 'password', autocomplete: 'current-password' })}<button>Confirm</button>`)}`,
    )
  }

  async store(ctx: HttpContext) {
    const { password } = await ctx.request.validate(vine.object({ password: vine.string() }))
    const user = (await ctx.auth.user()) as User
    if (!(await ctx.auth.validate({ email: user.email, password }))) {
      throw new ValidationException({ password: ['The provided password is incorrect.'] })
    }
    ctx.session.passwordConfirmed()
    return ctx.response.redirect().intended('/dashboard')
  }
}

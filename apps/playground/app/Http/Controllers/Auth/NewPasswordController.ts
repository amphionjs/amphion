import { Password } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import type User from '#app/Models/User.ts'
import { html } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** Choosing a new password from a reset link, like Laravel Breeze's NewPasswordController. */
export default class NewPasswordController {
  async create(ctx: HttpContext) {
    const email = String(ctx.request.query('email') ?? '')
    return page(
      ctx,
      'Choose a new password',
      form(
        '/reset-password',
        html`<input type="hidden" name="token" value="${ctx.params.token}">
${field(ctx, 'email', 'Email', { type: 'email', autocomplete: 'username', value: email })}
${field(ctx, 'password', 'New password', { type: 'password', autocomplete: 'new-password' })}
${field(ctx, 'password_confirmation', 'Confirm password', { type: 'password', autocomplete: 'new-password' })}
<button>Reset password</button>`,
      ),
    )
  }

  async store(ctx: HttpContext) {
    const data = await ctx.request.validate(
      vine.object({
        token: vine.string(),
        email: vine.string().email(),
        password: vine.string().minLength(8).maxLength(255).confirmed(),
      }),
    )
    const status = await Password.reset(
      { email: data.email.toLowerCase(), token: data.token, password: data.password },
      async (user, password) => {
        const model = user as User
        model.password = password
        await model.save()
      },
    )
    if (status !== Password.PASSWORD_RESET) {
      throw new ValidationException({ email: [Password.message(status)] })
    }
    return ctx.response.redirect().to('/login').with('status', Password.message(status))
  }
}

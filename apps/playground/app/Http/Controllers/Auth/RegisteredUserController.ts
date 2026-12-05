import { AuthManager } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import User from '#app/Models/User.ts'
import { html } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** Registration, like Laravel Breeze's RegisteredUserController. */
export default class RegisteredUserController {
  async create(ctx: HttpContext) {
    return page(
      ctx,
      'Register',
      form(
        '/register',
        html`${field(ctx, 'name', 'Name', { autocomplete: 'name' })}
${field(ctx, 'email', 'Email', { type: 'email', autocomplete: 'username' })}
${field(ctx, 'password', 'Password', { type: 'password', autocomplete: 'new-password' })}
${field(ctx, 'password_confirmation', 'Confirm password', { type: 'password', autocomplete: 'new-password' })}
<button>Register</button>
<p class="muted">Already registered? <a href="/login">Log in</a></p>`,
      ),
    )
  }

  async store(ctx: HttpContext) {
    const data = await ctx.request.validate(
      vine.object({
        name: vine.string().maxLength(255),
        email: vine.string().email().maxLength(255),
        password: vine.string().minLength(8).maxLength(255).confirmed(),
      }),
    )
    const email = data.email.toLowerCase()
    if ((await User.query().where('email', email).first()) !== undefined) {
      throw new ValidationException({ email: ['The email has already been taken.'] })
    }
    const user = await User.create({ name: data.name, email, password: data.password })
    await ctx.container.make(AuthManager).emit('registered', { user })
    await user.sendEmailVerificationNotification()
    await ctx.auth.login(user)
    return ctx.response.redirect().to('/dashboard')
  }
}

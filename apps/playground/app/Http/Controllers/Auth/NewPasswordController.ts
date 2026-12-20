import { Password } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { ValidationException, v } from '@amphion/validator'
import type User from '#app/Models/User.ts'

/** Choosing a new password from a reset link, like Laravel Breeze's NewPasswordController. */
export default class NewPasswordController {
  create(ctx: HttpContext) {
    return inertia('Auth/ResetPassword', {
      token: String(ctx.params.token),
      email: String(ctx.request.query('email') ?? ''),
    })
  }

  async store(ctx: HttpContext) {
    const data = await ctx.request.validate(
      v.object({
        token: v.string(),
        email: v.string().email(),
        password: v.string().min(8).max(255).confirmed(),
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

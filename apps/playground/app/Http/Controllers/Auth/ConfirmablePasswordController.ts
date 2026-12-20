import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { ValidationException, v } from '@amphion/validator'
import type User from '#app/Models/User.ts'

/** Asking for the password again before sensitive pages (the `password.confirm` middleware). */
export default class ConfirmablePasswordController {
  show() {
    return inertia('Auth/ConfirmPassword')
  }

  async store(ctx: HttpContext) {
    const { password } = await ctx.request.validate(v.object({ password: v.string() }))
    const user = (await ctx.auth.user()) as User
    if (!(await ctx.auth.validate({ email: user.email, password }))) {
      throw new ValidationException({ password: [__('auth.password')] })
    }
    ctx.session.passwordConfirmed()
    return ctx.response.redirect().intended('/dashboard')
  }
}

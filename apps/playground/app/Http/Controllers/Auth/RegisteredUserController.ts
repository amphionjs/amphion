import { AuthManager } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { v } from '@amphion/validator'
import User from '#app/Models/User.ts'

/** Registration, like Laravel Breeze's RegisteredUserController. */
export default class RegisteredUserController {
  create() {
    return inertia('Auth/Register')
  }

  async store(ctx: HttpContext) {
    const data = await ctx.request.validate(
      v.object({
        name: v.string().max(255),
        email: v.string().toLowerCase().email().max(255).unique('users'),
        password: v.string().min(8).max(255).confirmed(),
      }),
    )
    const user = await User.create({ name: data.name, email: data.email, password: data.password })
    await ctx.container.make(AuthManager).emit('registered', { user })
    await user.sendEmailVerificationNotification()
    await ctx.auth.login(user)
    return ctx.response.redirect().to('/dashboard')
  }
}

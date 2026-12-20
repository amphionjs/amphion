import { startTwoFactorChallenge } from '@amphion/auth'
import { config } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { ValidationException, v } from '@amphion/validator'
import type User from '#app/Models/User.ts'

/** Logging in and out, like Laravel Breeze's AuthenticatedSessionController, with Fortify's 2FA. */
export default class AuthenticatedSessionController {
  create() {
    const github = Boolean(
      config('services.github.clientId') && config('services.github.clientSecret'),
    )
    return inertia('Auth/Login', { github })
  }

  async store(ctx: HttpContext) {
    const { email, password } = await ctx.request.validate(
      v.object({ email: v.string().email(), password: v.string() }),
    )
    const remember = ctx.request.boolean('remember')
    let challenged = false
    const ok = await ctx.auth.attemptWhen(
      { email: email.toLowerCase(), password },
      (user) => {
        // Right password, but a second factor is on: ask for it before logging in.
        if ((user as User).hasEnabledTwoFactorAuthentication()) {
          startTwoFactorChallenge(ctx, user, remember)
          challenged = true
          return false
        }
        return true
      },
      remember,
    )
    if (challenged) return ctx.response.redirect().to('/two-factor-challenge')
    if (!ok) throw new ValidationException({ email: [__('auth.failed')] })
    return ctx.response.redirect().intended('/dashboard')
  }

  async destroy(ctx: HttpContext) {
    await ctx.auth.logout()
    return ctx.response.redirect().to('/')
  }
}

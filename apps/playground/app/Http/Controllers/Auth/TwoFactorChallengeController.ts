import { completeTwoFactorChallenge, twoFactorChallengedUser } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { ValidationException } from '@amphion/validator'

/** The second step of a login with two-factor authentication, like Fortify's. */
export default class TwoFactorChallengeController {
  async create(ctx: HttpContext) {
    if ((await twoFactorChallengedUser(ctx)) === undefined) {
      return ctx.response.redirect().to('/login')
    }
    return inertia('Auth/TwoFactorChallenge')
  }

  async store(ctx: HttpContext) {
    const code = ctx.request.input('code') as string | null
    const recoveryCode = ctx.request.input('recovery_code') as string | null
    if (!(await completeTwoFactorChallenge(ctx, { code, recoveryCode }))) {
      const fieldName = recoveryCode ? 'recovery_code' : 'code'
      throw new ValidationException({
        [fieldName]: [__('The provided two factor authentication code was invalid.')],
      })
    }
    return ctx.response.redirect().intended('/dashboard')
  }
}

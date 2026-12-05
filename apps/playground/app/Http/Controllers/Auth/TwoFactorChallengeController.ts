import { completeTwoFactorChallenge, twoFactorChallengedUser } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { ValidationException } from '@amphion/validator'
import { html } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** The second step of a login with two-factor authentication, like Fortify's. */
export default class TwoFactorChallengeController {
  async create(ctx: HttpContext) {
    if ((await twoFactorChallengedUser(ctx)) === undefined) {
      return ctx.response.redirect().to('/login')
    }
    return page(
      ctx,
      'Two-factor authentication',
      html`<p>Enter the code from your authenticator app.</p>
${form('/two-factor-challenge', html`${field(ctx, 'code', 'Code', { autocomplete: 'one-time-code' })}<button>Log in</button>`)}
<section>
<p class="muted">Lost your device? Use one of your recovery codes.</p>
${form('/two-factor-challenge', html`${field(ctx, 'recovery_code', 'Recovery code', { autocomplete: 'off' })}<button>Log in</button>`)}
</section>`,
    )
  }

  async store(ctx: HttpContext) {
    const code = ctx.request.input('code') as string | null
    const recoveryCode = ctx.request.input('recovery_code') as string | null
    if (!(await completeTwoFactorChallenge(ctx, { code, recoveryCode }))) {
      const fieldName = recoveryCode ? 'recovery_code' : 'code'
      throw new ValidationException({
        [fieldName]: ['The provided two factor authentication code was invalid.'],
      })
    }
    return ctx.response.redirect().intended('/dashboard')
  }
}

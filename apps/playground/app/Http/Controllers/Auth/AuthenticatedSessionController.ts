import { startTwoFactorChallenge } from '@amphion/auth'
import { config } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import type User from '#app/Models/User.ts'
import { html, raw } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/** Logging in and out, like Laravel Breeze's AuthenticatedSessionController, with Fortify's 2FA. */
export default class AuthenticatedSessionController {
  async create(ctx: HttpContext) {
    const github = config('services.github.clientId') && config('services.github.clientSecret')
    return page(
      ctx,
      'Log in',
      html`${form(
        '/login',
        html`${field(ctx, 'email', 'Email', { type: 'email', autocomplete: 'username webauthn' })}
${field(ctx, 'password', 'Password', { type: 'password', autocomplete: 'current-password' })}
<label><input type="checkbox" name="remember" value="1"> Remember me</label>
<button>Log in</button>
<p class="muted"><a href="/forgot-password">Forgot your password?</a> · <a href="/register">Register</a></p>`,
      )}
<section>
  <button type="button" data-passkey-login>Log in with a passkey</button>
  <span class="error" data-passkey-error></span>
  ${github ? html`<p><a href="/auth/github/redirect">Log in with GitHub</a></p>` : raw('')}
</section>`,
      { scripts: ['/assets/webauthn.js', '/assets/passkeys.js'] },
    )
  }

  async store(ctx: HttpContext) {
    const { email, password } = await ctx.request.validate(
      vine.object({ email: vine.string().email(), password: vine.string() }),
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
    if (!ok)
      throw new ValidationException({ email: ['These credentials do not match our records.'] })
    return ctx.response.redirect().intended('/dashboard')
  }

  async destroy(ctx: HttpContext) {
    await ctx.auth.logout()
    return ctx.response.redirect().to('/')
  }
}

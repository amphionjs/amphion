import { Passkey, passkeyRegistrationOptions, registerPasskey } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { ValidationException } from '@amphion/validator'
import type User from '#app/Models/User.ts'
import { html, raw } from '#app/Support/html.ts'
import { field, form, page } from '#app/Support/layout.ts'

/**
 * The security page: two-factor authentication and passkeys. Its routes need a verified email
 * and a recently confirmed password.
 */
export default class SecurityController {
  /** The page; `codes` are new recovery codes, shown once (only their hashes are stored). */
  async show(ctx: HttpContext, codes: readonly string[] = []) {
    const user = (await ctx.auth.user()) as User
    const passkeys = (await user.passkeys().orderBy('id').get()).all()
    return page(
      ctx,
      'Security',
      html`<section><h2>Two-factor authentication</h2>${this.#twoFactor(ctx, user, codes)}</section>
<section><h2>Passkeys</h2>
${passkeys.length === 0 ? html`<p class="muted">No passkeys yet.</p>` : raw('')}
<ul>${passkeys.map(
        (
          passkey,
        ) => html`<li>${passkey.name} <span class="muted">added ${passkey.created_at?.toString().slice(0, 10)}${passkey.last_used_at ? html`, last used ${passkey.last_used_at.toString().slice(0, 10)}` : ''}</span>
${form(`/user/passkeys/${passkey.id}`, html`<button>Remove</button>`, 'DELETE')}</li>`,
      )}</ul>
<label>Name <input type="text" name="passkey_name" value="My passkey"></label>
<button type="button" data-passkey-register>Add a passkey</button>
<span class="error" data-passkey-error></span>
</section>`,
      { scripts: ['/assets/webauthn.js', '/assets/passkeys.js'] },
    )
  }

  #twoFactor(ctx: HttpContext, user: User, codes: readonly string[]) {
    const recovery =
      codes.length === 0
        ? raw('')
        : html`<p>Store these recovery codes somewhere safe. Each one works once, and they are not shown again.</p>
<pre class="codes">${codes.join('\n')}</pre>`
    if (user.hasEnabledTwoFactorAuthentication()) {
      return html`<p>On. ${user.recoveryCodesLeft()} recovery codes left.</p>${recovery}
${form('/user/two-factor/recovery-codes', html`<button>New recovery codes</button>`)}
${form('/user/two-factor', html`<button>Turn off</button>`, 'DELETE')}`
    }
    if (user.two_factor_confirmed_at === null && user.getAttribute('two_factor_secret')) {
      return html`<p>Add this key to your authenticator app, then enter the code it shows.</p>
<pre class="codes">${user.twoFactorOtpauthUrl()}</pre>${recovery}
${form('/user/two-factor/confirm', html`${field(ctx, 'code', 'Code', { autocomplete: 'one-time-code' })}<button>Confirm</button>`)}`
    }
    return html`<p>Off. Turn it on to ask for a code from your phone at each login.</p>
${form('/user/two-factor', html`<button>Turn on</button>`)}`
  }

  async enableTwoFactor(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    return this.show(ctx, await user.enableTwoFactorAuthentication())
  }

  async confirmTwoFactor(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (!(await user.confirmTwoFactorAuthentication(String(ctx.request.input('code') ?? '')))) {
      throw new ValidationException({
        code: ['The provided two factor authentication code was invalid.'],
      })
    }
    return ctx.response
      .redirect()
      .to('/user/security')
      .with('status', 'Two-factor authentication is on.')
  }

  async disableTwoFactor(ctx: HttpContext) {
    await ((await ctx.auth.user()) as User).disableTwoFactorAuthentication()
    return ctx.response
      .redirect()
      .to('/user/security')
      .with('status', 'Two-factor authentication is off.')
  }

  async regenerateRecoveryCodes(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    return this.show(ctx, await user.regenerateRecoveryCodes())
  }

  async passkeyOptions(ctx: HttpContext) {
    return passkeyRegistrationOptions(ctx, (await ctx.auth.user()) as User)
  }

  async storePasskey(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    const name = String(ctx.request.input('name', 'Passkey')).trim() || 'Passkey'
    await registerPasskey(ctx, user, ctx.request.input('response') as never, name)
    return { ok: true }
  }

  async destroyPasskey(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    await Passkey.query().where('user_id', user.id).where('id', Number(ctx.params.passkey)).delete()
    return ctx.response.redirect().to('/user/security').with('status', 'The passkey was removed.')
  }
}

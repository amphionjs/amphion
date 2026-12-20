import { Passkey, passkeyRegistrationOptions, registerPasskey } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { ValidationException } from '@amphion/validator'
import type User from '#app/Models/User.ts'

/**
 * The security page: two-factor authentication and passkeys. Its routes need a verified email
 * and a recently confirmed password.
 */
export default class SecurityController {
  /** The page; `codes` are new recovery codes, shown once (only their hashes are stored). */
  async show(ctx: HttpContext, codes: readonly string[] = []) {
    const user = (await ctx.auth.user()) as User
    const passkeys = (await user.passkeys().orderBy('id').get()).all()
    const enabled = user.hasEnabledTwoFactorAuthentication()
    const pending =
      !enabled &&
      user.two_factor_confirmed_at === null &&
      Boolean(user.getAttribute('two_factor_secret'))
    return inertia('Security', {
      twoFactor: {
        enabled,
        // The otpauth:// URL the authenticator app adds, while setup waits for a code.
        otpauthUrl: pending ? user.twoFactorOtpauthUrl() : null,
        status: enabled ? __('ui.security.on', { count: user.recoveryCodesLeft() }) : null,
      },
      recoveryCodes: [...codes],
      passkeys: passkeys.map((passkey) => ({
        id: passkey.id,
        name: passkey.name,
        createdAt: passkey.created_at?.toString().slice(0, 10) ?? null,
        lastUsedAt: passkey.last_used_at?.toString().slice(0, 10) ?? null,
      })),
    })
  }

  async enableTwoFactor(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    return this.show(ctx, await user.enableTwoFactorAuthentication())
  }

  async confirmTwoFactor(ctx: HttpContext) {
    const user = (await ctx.auth.user()) as User
    if (!(await user.confirmTwoFactorAuthentication(String(ctx.request.input('code') ?? '')))) {
      throw new ValidationException({
        code: [__('The provided two factor authentication code was invalid.')],
      })
    }
    return ctx.response
      .redirect()
      .to('/user/security')
      .with('status', __('Two-factor authentication is on.'))
  }

  async disableTwoFactor(ctx: HttpContext) {
    await ((await ctx.auth.user()) as User).disableTwoFactorAuthentication()
    return ctx.response
      .redirect()
      .to('/user/security')
      .with('status', __('Two-factor authentication is off.'))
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
    return ctx.response
      .redirect()
      .to('/user/security')
      .with('status', __('The passkey was removed.'))
  }
}

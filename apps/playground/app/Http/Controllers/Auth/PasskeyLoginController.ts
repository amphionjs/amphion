import { loginWithPasskey, passkeyAuthenticationOptions } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'

/** Logging in with a passkey (the button on the login page; see resources/assets/passkeys.js). */
export default class PasskeyLoginController {
  options(ctx: HttpContext) {
    return passkeyAuthenticationOptions(ctx)
  }

  async store(ctx: HttpContext) {
    await loginWithPasskey(ctx, ctx.request.input('response') as never)
    // Checked to stay in this app, as redirect().intended() does.
    return { redirect: ctx.response.redirect().getIntendedUrl('/dashboard') }
  }
}

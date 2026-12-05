import type { HttpContext } from '@amphion/http'
import { AuthorizationException } from '@amphion/validator'
import { AuthManager } from './manager.ts'
import { emailVerificationHash } from './models/authenticatable.ts'
import { safeEqual } from './providers/orm-user-provider.ts'

interface VerifiableUser {
  getAuthIdentifier(): unknown
  getEmailForVerification(): string
  hasVerifiedEmail(): boolean
  markEmailAsVerified(): Promise<boolean>
}

/**
 * Handles a click on a verification link, like Laravel's `EmailVerificationRequest`: the route
 * (`verification.verify`, `/email/verify/{id}/{hash}`, with the `auth` and `signed` middleware)
 * must belong to the logged-in user and their current email. Marks the email verified and fires
 * `verified` once. Throws `E_UNAUTHORIZED_ACTION` (403) for someone else's link.
 */
export async function verifyEmail(ctx: HttpContext): Promise<void> {
  const user = (await ctx.auth.user()) as VerifiableUser | undefined
  const { id, hash } = ctx.params as { id?: unknown; hash?: unknown }
  if (
    user === undefined ||
    String(user.getAuthIdentifier()) !== String(id) ||
    typeof hash !== 'string' ||
    !safeEqual(hash, emailVerificationHash(user.getEmailForVerification()))
  ) {
    throw new AuthorizationException()
  }
  if (user.hasVerifiedEmail()) return
  await user.markEmailAsVerified()
  await ctx.container.make(AuthManager).emit('verified', { user: user as never })
}

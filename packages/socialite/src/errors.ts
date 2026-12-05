import { Exception } from '@amphion/core'

/**
 * The callback's `state` does not match the one this browser was sent with (400), like
 * Socialite's `InvalidStateException`: a forged or replayed callback, or an expired session.
 */
export class InvalidStateException extends Exception {
  static override status = 400
  static override code: string | undefined = 'E_SOCIALITE_INVALID_STATE'
}

/** The provider refused the login, or its answer did not verify (400). */
export class SocialiteException extends Exception {
  static override status = 400
  static override code: string | undefined = 'E_SOCIALITE_FAILED'
}

/** `config/services.ts` has no such provider, or it is incomplete. */
export class InvalidSocialiteConfigException extends Exception {
  static override code: string | undefined = 'E_SOCIALITE_CONFIG'
  static override help: string | undefined =
    'Add the provider to config/services.ts with clientId, clientSecret and redirect.'
}

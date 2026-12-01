import { Exception } from '@amphion/core'

// The errors @amphion/encryption throws. Messages never contain a key or a payload.

/** How to fix a missing or invalid key. */
export const GENERATE_KEY_HINT: string = 'Run node lyre.ts key:generate.'

/** `APP_KEY` is not set. */
export class MissingAppKeyException extends Exception {
  static override code: string | undefined = 'E_MISSING_APP_KEY'
  static override help: string | undefined = GENERATE_KEY_HINT
}

/** A key is set but is not a `base64:` value of exactly 32 bytes. */
export class InvalidAppKeyException extends Exception {
  static override code: string | undefined = 'E_INVALID_APP_KEY'
  static override help: string | undefined = GENERATE_KEY_HINT
}

/**
 * A payload could not be decrypted: it was changed, made with another key or purpose, or has
 * expired. Laravel's `DecryptException`.
 */
export class DecryptException extends Exception {
  static override code: string | undefined = 'E_DECRYPT'
}

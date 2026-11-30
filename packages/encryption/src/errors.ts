import { Exception } from '@amphion/core'

// The errors @amphion/encryption throws. Messages never contain a key or a payload.

/** The one-liner that prints a new key, until `node lyre.ts key:generate` exists (Phase 3). */
export const GENERATE_KEY_HINT: string =
  "Generate one with: node -e \"console.log('base64:' + require('node:crypto').randomBytes(32).toString('base64'))\" and set APP_KEY in .env."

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

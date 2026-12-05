import bcrypt from 'bcryptjs'
import { PasswordTooLongException } from '../errors.ts'
import type { Hasher, HashInfo } from './hasher.ts'

/** bcrypt options, as in Laravel's `config/hashing.php`. */
export interface BcryptOptions {
  /** The cost (log2 of the rounds). Default 12. */
  rounds?: number
}

const BCRYPT = /^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/
const MAX_BYTES = 72

/**
 * bcrypt through bcryptjs (pure JavaScript). It verifies `$2y$` hashes from PHP and Laravel, so
 * users of a migrated app keep their passwords; `needsRehash()` then moves them to the default
 * driver at their next login.
 *
 * bcrypt reads only the first 72 bytes, so `make()` refuses a longer password instead of
 * silently ignoring the rest.
 */
export class BcryptHasher implements Hasher {
  readonly #rounds: number

  constructor(options: BcryptOptions = {}) {
    this.#rounds = options.rounds ?? 12
  }

  async make(value: string): Promise<string> {
    if (Buffer.byteLength(value) > MAX_BYTES) {
      throw new PasswordTooLongException('The value is longer than 72 bytes, the bcrypt limit.')
    }
    return bcrypt.hash(value, this.#rounds)
  }

  async check(value: string, hashedValue: string): Promise<boolean> {
    if (!BCRYPT.test(hashedValue)) return false
    // A longer value would match the hash of its first 72 bytes.
    if (Buffer.byteLength(value) > MAX_BYTES) return false
    return bcrypt.compare(value, hashedValue)
  }

  needsRehash(hashedValue: string): boolean {
    const match = BCRYPT.exec(hashedValue)
    return match === null || Number(match[1]) !== this.#rounds
  }

  owns(hashedValue: string): boolean {
    return BCRYPT.test(hashedValue)
  }

  info(hashedValue: string): HashInfo {
    const match = BCRYPT.exec(hashedValue)
    if (match === null) return { algorithm: 'unknown', options: {} }
    return { algorithm: 'bcrypt', options: { rounds: Number(match[1]) } }
  }
}

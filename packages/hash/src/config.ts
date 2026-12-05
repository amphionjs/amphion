import type { Argon2Options } from './drivers/argon2.ts'
import type { BcryptOptions } from './drivers/bcrypt.ts'
import type { ScryptOptions } from './drivers/scrypt.ts'

/** The built-in drivers. */
export type HashDriverName = 'argon2id' | 'argon2i' | 'bcrypt' | 'scrypt'

/** `config/hashing.ts`, like Laravel's `config/hashing.php`. */
export interface HashingConfig {
  /** The driver new hashes use. Default `argon2id`. */
  driver?: HashDriverName | (string & {})
  /** bcrypt options. */
  bcrypt?: BcryptOptions
  /** argon2id and argon2i options. */
  argon?: Argon2Options
  /** scrypt options. */
  scrypt?: ScryptOptions
}

/**
 * Types `config/hashing.ts`:
 *
 * ```ts
 * // config/hashing.ts
 * import { defineHashingConfig } from '@amphion/hash'
 *
 * export default defineHashingConfig({
 *   driver: 'argon2id',
 *   argon: { memory: 65536, time: 4, threads: 1 },
 *   bcrypt: { rounds: 12 },
 * })
 * ```
 */
export function defineHashingConfig<const T extends HashingConfig>(config: T): T {
  return config
}

import * as argon2 from 'argon2'
import { parsePhc } from '../phc.ts'
import type { Hasher, HashInfo } from './hasher.ts'

/** argon2 cost options, named as in Laravel's `config/hashing.php`. */
export interface Argon2Options {
  /** Memory in KiB. Default 65536 (64 MiB). */
  memory?: number
  /** Iterations. Default 4. */
  time?: number
  /** Parallel lanes. Default 1. */
  threads?: number
}

/** The argon2 variants this driver makes. argon2d is not meant for passwords. */
export type Argon2Variant = 'argon2id' | 'argon2i'

const TYPES: Record<Argon2Variant, 0 | 1 | 2> = {
  argon2i: argon2.argon2i,
  argon2id: argon2.argon2id,
}

/**
 * argon2id (or argon2i) through the `argon2` package, the reference C implementation. Hashes
 * are PHC strings, the same format PHP's `password_hash()` writes, so hashes from a Laravel app
 * verify here and the other way round.
 */
export class Argon2Hasher implements Hasher {
  readonly #type: Argon2Variant
  readonly #memory: number
  readonly #time: number
  readonly #threads: number

  constructor(options: Argon2Options = {}, type: Argon2Variant = 'argon2id') {
    this.#type = type
    this.#memory = options.memory ?? 65536
    this.#time = options.time ?? 4
    this.#threads = options.threads ?? 1
  }

  make(value: string): Promise<string> {
    return argon2.hash(value, {
      type: TYPES[this.#type],
      memoryCost: this.#memory,
      timeCost: this.#time,
      parallelism: this.#threads,
    })
  }

  async check(value: string, hashedValue: string): Promise<boolean> {
    if (!isArgon2(hashedValue)) return false
    try {
      return await argon2.verify(hashedValue, value)
    } catch {
      // A malformed hash is a failed check, never an error that reveals the stored value.
      return false
    }
  }

  needsRehash(hashedValue: string): boolean {
    const phc = parsePhc(hashedValue)
    if (phc === undefined || phc.id !== this.#type) return true
    return (
      phc.params.m !== this.#memory || phc.params.t !== this.#time || phc.params.p !== this.#threads
    )
  }

  owns(hashedValue: string): boolean {
    return isArgon2(hashedValue)
  }

  info(hashedValue: string): HashInfo {
    const phc = parsePhc(hashedValue)
    if (phc === undefined || !isArgon2(hashedValue)) return { algorithm: 'unknown', options: {} }
    return {
      algorithm: phc.id,
      options: { memory: phc.params.m ?? 0, time: phc.params.t ?? 0, threads: phc.params.p ?? 0 },
    }
  }
}

function isArgon2(hashedValue: string): boolean {
  return hashedValue.startsWith('$argon2id$') || hashedValue.startsWith('$argon2i$')
}

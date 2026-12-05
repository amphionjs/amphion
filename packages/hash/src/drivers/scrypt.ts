import {
  type ScryptOptions as NodeScryptOptions,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { formatPhc, parsePhc } from '../phc.ts'
import type { Hasher, HashInfo } from './hasher.ts'

/** scrypt cost options. */
export interface ScryptOptions {
  /** The CPU and memory cost N, a power of two. Default 16384. */
  cost?: number
  /** The block size r. Default 8. */
  blockSize?: number
  /** Parallelization p. Default 1. */
  parallelization?: number
  /** Bytes of hash output. Default 64. */
  keyLength?: number
  /** Bytes of random salt. Default 16. */
  saltLength?: number
}

/**
 * scrypt from `node:crypto`, with no dependency. Hashes are PHC strings:
 * `$scrypt$n=16384,r=8,p=1$salt$hash`.
 */
export class ScryptHasher implements Hasher {
  readonly #cost: number
  readonly #blockSize: number
  readonly #parallelization: number
  readonly #keyLength: number
  readonly #saltLength: number

  constructor(options: ScryptOptions = {}) {
    this.#cost = options.cost ?? 16384
    this.#blockSize = options.blockSize ?? 8
    this.#parallelization = options.parallelization ?? 1
    this.#keyLength = options.keyLength ?? 64
    this.#saltLength = options.saltLength ?? 16
  }

  async make(value: string): Promise<string> {
    const salt = randomBytes(this.#saltLength)
    const params = { n: this.#cost, r: this.#blockSize, p: this.#parallelization }
    const hash = await derive(value, salt, this.#keyLength, params)
    return formatPhc({ id: 'scrypt', version: undefined, params, salt, hash })
  }

  async check(value: string, hashedValue: string): Promise<boolean> {
    const phc = parsePhc(hashedValue)
    if (phc === undefined || phc.id !== 'scrypt') return false
    const { n, r, p } = phc.params
    if (n === undefined || r === undefined || p === undefined || !withinLimits(n, r, p))
      return false
    if (phc.hash.length === 0 || phc.hash.length > 256) return false
    try {
      const hash = await derive(value, phc.salt, phc.hash.length, { n, r, p })
      return timingSafeEqual(hash, phc.hash)
    } catch {
      // Parameters out of range (a damaged or hostile hash) fail the check.
      return false
    }
  }

  needsRehash(hashedValue: string): boolean {
    const phc = parsePhc(hashedValue)
    if (phc === undefined || phc.id !== 'scrypt') return true
    return (
      phc.params.n !== this.#cost ||
      phc.params.r !== this.#blockSize ||
      phc.params.p !== this.#parallelization ||
      phc.hash.length !== this.#keyLength
    )
  }

  owns(hashedValue: string): boolean {
    return hashedValue.startsWith('$scrypt$')
  }

  info(hashedValue: string): HashInfo {
    const phc = parsePhc(hashedValue)
    if (phc === undefined || phc.id !== 'scrypt') return { algorithm: 'unknown', options: {} }
    return {
      algorithm: 'scrypt',
      options: {
        cost: phc.params.n ?? 0,
        blockSize: phc.params.r ?? 0,
        parallelization: phc.params.p ?? 0,
      },
    }
  }
}

/** scrypt needs 128 * N * r bytes; one check may use at most this much. */
const MAX_MEMORY = 256 * 1024 * 1024

/** Refuses parameters that would make one check take minutes or gigabytes. */
function withinLimits(n: number, r: number, p: number): boolean {
  const powerOfTwo = n >= 2 && (n & (n - 1)) === 0
  return powerOfTwo && r >= 1 && p >= 1 && p <= 16 && 128 * n * r <= MAX_MEMORY
}

/** Memory scrypt needs for these parameters, with room to spare (Node's default cap is 32 MiB). */
function derive(
  value: string,
  salt: Buffer,
  keyLength: number,
  { n, r, p }: { n: number; r: number; p: number },
): Promise<Buffer> {
  const options: NodeScryptOptions = { N: n, r, p, maxmem: 128 * n * r + 1024 * 1024 }
  return new Promise((resolve, reject) => {
    scrypt(value, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key)))
  })
}

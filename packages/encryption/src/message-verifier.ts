import { createHmac, timingSafeEqual } from 'node:crypto'
import { parseDuration } from '@amphion/core'
import { decode } from './encrypter.ts'
import { type DerivedKeys, expiryFrom, type KeyRingOptions, keyRing } from './key.ts'

/** Options for {@link MessageVerifier.sign}. */
export interface SignOptions {
  /** What the value is for. Verifying with another purpose fails. */
  purpose?: string
  /** How long the signature stays valid: milliseconds or a duration such as `'7d'`. */
  expiresIn?: string | number
}

/** Options for {@link MessageVerifier.unsign}. */
export interface UnsignOptions {
  /** Must match the purpose the value was signed with. */
  purpose?: string
}

/** Options for {@link MessageVerifier}. */
export type MessageVerifierOptions = KeyRingOptions

interface Envelope {
  v?: unknown
  p?: string
  e?: number
}

// Domain separation: a signature made by sign() can never pass check(), and the reverse.
const MESSAGE = 'message\0'
const RAW = 'raw\0'
const MAC_LENGTH = 32

/**
 * Signed values with HMAC-SHA256. The value stays readable (it is only base64url-encoded), but
 * nobody without the key can change it or make a new one. Use it for tokens in links, such as
 * unsubscribe or invitation links; use the encrypter when the value must stay secret.
 *
 * ```ts
 * const token = verifier.sign({ userId: 1 }, { purpose: 'unsubscribe', expiresIn: '7d' })
 * verifier.unsign(token, { purpose: 'unsubscribe' }) // { userId: 1 }, or null if invalid
 * ```
 */
export class MessageVerifier {
  readonly #keys: readonly DerivedKeys[]

  constructor(options: MessageVerifierOptions) {
    this.#keys = keyRing(options)
  }

  /** Signs any JSON-serializable value. Returns `data.signature`, both base64url. */
  sign(value: unknown, options: SignOptions = {}): string {
    const envelope: Envelope = { v: value }
    if (options.purpose !== undefined) envelope.p = options.purpose
    const expiresAt = expiryFrom(
      options.expiresIn === undefined ? undefined : parseDuration(options.expiresIn),
    )
    if (expiresAt !== undefined) envelope.e = expiresAt
    const data = Buffer.from(JSON.stringify(envelope)).toString('base64url')
    return `${data}.${this.#mac(this.#current, MESSAGE + data).toString('base64url')}`
  }

  /**
   * Returns the value of a token made by {@link sign}, or `null` when the signature is wrong, the
   * purpose differs, or it has expired.
   */
  unsign<T = unknown>(signed: string, options: UnsignOptions = {}): T | null {
    if (typeof signed !== 'string') return null
    const dot = signed.lastIndexOf('.')
    if (dot === -1) return null
    const data = signed.slice(0, dot)
    if (!this.#verify(MESSAGE + data, signed.slice(dot + 1))) return null
    let envelope: Envelope
    try {
      envelope = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as Envelope
    } catch {
      return null
    }
    if ((envelope.p ?? null) !== (options.purpose ?? null)) return null
    if (envelope.e !== undefined && Date.now() >= envelope.e) return null
    return (envelope.v ?? null) as T | null
  }

  /** The base64url HMAC of a string, made with the current key. Signed URLs use it. */
  signature(data: string): string {
    return this.#mac(this.#current, RAW + data).toString('base64url')
  }

  /** True when `signature` is {@link signature} of `data` under the current or a previous key. */
  check(data: string, signature: string): boolean {
    return typeof data === 'string' && this.#verify(RAW + data, signature)
  }

  get #current(): DerivedKeys {
    return this.#keys[0] as DerivedKeys
  }

  #mac(keys: DerivedKeys, data: string): Buffer {
    return createHmac('sha256', keys.signing).update(data, 'utf8').digest()
  }

  #verify(data: string, signature: string): boolean {
    if (typeof signature !== 'string') return false
    const given = decode(signature)
    if (!given || given.length !== MAC_LENGTH) return false
    let valid = false
    // Check every key, so the time taken does not reveal which one matched.
    for (const keys of this.#keys) {
      if (timingSafeEqual(this.#mac(keys, data), given)) valid = true
    }
    return valid
  }
}

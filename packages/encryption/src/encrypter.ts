import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { parseDuration } from '@amphion/core'
import { DecryptException } from './errors.ts'
import { type DerivedKeys, expiryFrom, type KeyRingOptions, keyRing } from './key.ts'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12
const TAG_LENGTH = 16

/** Options for {@link Encrypter.encrypt}. */
export interface EncryptOptions {
  /**
   * What the value is for, such as a cookie name. Decrypting with another purpose fails, so a
   * value cannot be moved from one place to another.
   */
  purpose?: string
  /** How long the value stays valid: milliseconds or a duration such as `'7d'`. */
  expiresIn?: string | number
}

/** Options for {@link Encrypter.decrypt}. */
export interface DecryptOptions {
  /** Must match the purpose the value was encrypted with. */
  purpose?: string
}

/** Options for {@link Encrypter}. */
export type EncrypterOptions = KeyRingOptions

interface Envelope {
  v?: unknown
  e?: number
}

/**
 * Authenticated encryption with AES-256-GCM, like Laravel's `Crypt`. Each call uses a random IV,
 * and a changed payload fails to decrypt instead of producing garbage.
 *
 * ```ts
 * const payload = encrypter.encrypt({ userId: 1 }, { purpose: 'remember', expiresIn: '30d' })
 * encrypter.decrypt(payload, { purpose: 'remember' }) // { userId: 1 }
 * ```
 *
 * Values are serialized as JSON. The payload is `iv.ciphertext.tag` in base64url, which is safe
 * in cookies and URLs. With `previousKeys`, values made before a key rotation still decrypt.
 */
export class Encrypter {
  readonly #keys: readonly DerivedKeys[]

  constructor(options: EncrypterOptions) {
    this.#keys = keyRing(options)
  }

  /** Encrypts any JSON-serializable value. */
  encrypt(value: unknown, options: EncryptOptions = {}): string {
    const envelope: Envelope = { v: value }
    const expiresAt = expiryFrom(
      options.expiresIn === undefined ? undefined : parseDuration(options.expiresIn),
    )
    if (expiresAt !== undefined) envelope.e = expiresAt
    return this.#seal(JSON.stringify(envelope), aad('json', options.purpose))
  }

  /** Decrypts a payload made by {@link encrypt}. Throws `DecryptException` when it is invalid. */
  decrypt<T = unknown>(payload: string, options: DecryptOptions = {}): T {
    const plaintext = this.#open(payload, aad('json', options.purpose))
    let envelope: Envelope
    try {
      envelope = JSON.parse(plaintext) as Envelope
    } catch {
      throw new DecryptException('The payload is invalid.')
    }
    if (envelope.e !== undefined && Date.now() >= envelope.e) {
      throw new DecryptException('The payload has expired.')
    }
    return envelope.v as T
  }

  /** Encrypts a string as is, without JSON. */
  encryptString(value: string, options: Pick<EncryptOptions, 'purpose'> = {}): string {
    return this.#seal(value, aad('string', options.purpose))
  }

  /** Decrypts a payload made by {@link encryptString}. */
  decryptString(payload: string, options: DecryptOptions = {}): string {
    return this.#open(payload, aad('string', options.purpose))
  }

  #seal(plaintext: string, additionalData: Buffer): string {
    const key = (this.#keys[0] as DerivedKeys).encryption
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH })
    cipher.setAAD(additionalData)
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return `${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${tag.toString('base64url')}`
  }

  #open(payload: string, additionalData: Buffer): string {
    if (typeof payload !== 'string') throw new DecryptException('The payload is invalid.')
    const parts = payload.split('.')
    if (parts.length !== 3) throw new DecryptException('The payload is invalid.')
    const iv = decode(parts[0] as string)
    const ciphertext = decode(parts[1] as string)
    const tag = decode(parts[2] as string)
    // Check the tag length first: GCM would otherwise accept a truncated tag, which is far
    // easier to forge.
    if (!iv || !ciphertext || !tag || iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) {
      throw new DecryptException('The payload is invalid.')
    }
    for (const keys of this.#keys) {
      try {
        const decipher = createDecipheriv(ALGORITHM, keys.encryption, iv, {
          authTagLength: TAG_LENGTH,
        })
        decipher.setAAD(additionalData)
        decipher.setAuthTag(tag)
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
      } catch {
        // Wrong key or changed payload: try the next key.
      }
    }
    throw new DecryptException('The payload is invalid.')
  }
}

/**
 * The additional authenticated data: the mode keeps `decrypt` and `decryptString` apart, and the
 * purpose binds the payload to one use.
 */
function aad(mode: 'json' | 'string', purpose: string | undefined): Buffer {
  return Buffer.from(JSON.stringify([mode, purpose ?? null]))
}

/** Strict base64url decoding: `undefined` when the text has characters outside the alphabet. */
export function decode(text: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return undefined
  return Buffer.from(text, 'base64url')
}

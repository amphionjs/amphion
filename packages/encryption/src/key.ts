import { hkdfSync, randomBytes } from 'node:crypto'
import { InvalidAppKeyException, MissingAppKeyException } from './errors.ts'

/** The length of an application key, in bytes (AES-256). */
export const KEY_LENGTH = 32

const PREFIX = 'base64:'

/** A key as the app passes it: a `base64:` string, as in `.env`, or raw bytes. */
export type KeyInput = string | Uint8Array

/** The two subkeys derived from one application key. */
export interface DerivedKeys {
  /** The AES-256-GCM key. */
  readonly encryption: Buffer
  /** The HMAC-SHA256 key. */
  readonly signing: Buffer
}

/**
 * Creates a new random application key in Laravel's format: `base64:` followed by 32 random
 * bytes encoded as base64.
 */
export function generateKey(): string {
  return PREFIX + randomBytes(KEY_LENGTH).toString('base64')
}

/**
 * Turns a key into its 32 bytes. `name` is used in error messages (`APP_KEY`,
 * `APP_PREVIOUS_KEYS[1]`); the key itself never appears in one.
 */
export function parseKey(input: KeyInput | undefined | null, name = 'APP_KEY'): Buffer {
  if (input === undefined || input === null || input === '') {
    throw new MissingAppKeyException(`${name} is not set.`)
  }
  if (typeof input !== 'string') {
    if (input.byteLength !== KEY_LENGTH) {
      throw new InvalidAppKeyException(`${name} must be ${KEY_LENGTH} bytes long.`)
    }
    return Buffer.from(input)
  }
  if (!input.startsWith(PREFIX)) {
    throw new InvalidAppKeyException(`${name} must start with "${PREFIX}".`)
  }
  const encoded = input.slice(PREFIX.length)
  const bytes = Buffer.from(encoded, 'base64')
  // Buffer's base64 decoder skips invalid characters, so check the value round-trips.
  if (bytes.toString('base64') !== encoded || bytes.byteLength !== KEY_LENGTH) {
    throw new InvalidAppKeyException(
      `${name} must be ${KEY_LENGTH} bytes encoded as base64 after "${PREFIX}".`,
    )
  }
  return bytes
}

/**
 * Derives separate encryption and signing keys with HKDF-SHA256, so the same key bytes are
 * never used for both AES and HMAC.
 */
export function deriveKeys(key: Buffer): DerivedKeys {
  return {
    encryption: Buffer.from(hkdfSync('sha256', key, '', 'amphion:encryption', KEY_LENGTH)),
    signing: Buffer.from(hkdfSync('sha256', key, '', 'amphion:signing', KEY_LENGTH)),
  }
}

/** Options shared by the encrypter and the message verifier. */
export interface KeyRingOptions {
  /** The current key. Everything new is encrypted or signed with it. */
  key: KeyInput | undefined | null
  /**
   * Keys used before a rotation. Values made with them still decrypt and verify, so rotating
   * `APP_KEY` does not log everyone out.
   */
  previousKeys?: readonly KeyInput[]
}

/** The current key first, then the previous keys, each derived once. */
export function keyRing(options: KeyRingOptions): readonly DerivedKeys[] {
  const ring = [deriveKeys(parseKey(options.key))]
  for (const [index, previous] of (options.previousKeys ?? []).entries()) {
    ring.push(deriveKeys(parseKey(previous, `APP_PREVIOUS_KEYS[${index}]`)))
  }
  return ring
}

/** Milliseconds since the epoch at which a value made now with `expiresIn` expires. */
export function expiryFrom(ms: number | undefined): number | undefined {
  return ms === undefined ? undefined : Date.now() + ms
}

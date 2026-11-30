/**
 * @amphion/encryption: AES-256-GCM encrypter and signed values (HMAC message verifier) with key
 * rotation, keyed from `APP_KEY`. Thin wrappers over `node:crypto`.
 */

export {
  type DecryptOptions,
  Encrypter,
  type EncrypterOptions,
  type EncryptOptions,
} from './encrypter.ts'
export { DecryptException, InvalidAppKeyException, MissingAppKeyException } from './errors.ts'
export { generateKey, KEY_LENGTH, type KeyInput, type KeyRingOptions, parseKey } from './key.ts'
export {
  MessageVerifier,
  type MessageVerifierOptions,
  type SignOptions,
  type UnsignOptions,
} from './message-verifier.ts'
export { EncryptionServiceProvider } from './provider.ts'

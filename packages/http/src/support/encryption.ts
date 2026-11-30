import type { Container } from '@amphion/core'
import { Encrypter, MessageVerifier } from '@amphion/encryption'
import { EncryptionNotRegisteredException } from '../exceptions/errors.ts'

/** The app's encrypter, or a clear error when encryption is not set up. */
export function encrypterFrom(container: Container, feature: string): Encrypter {
  if (!container.bound(Encrypter)) {
    throw new EncryptionNotRegisteredException(
      `${feature} need the encrypter, which is not registered.`,
    )
  }
  return container.make(Encrypter)
}

/** The app's message verifier, or a clear error when encryption is not set up. */
export function verifierFrom(container: Container, feature: string): MessageVerifier {
  if (!container.bound(MessageVerifier)) {
    throw new EncryptionNotRegisteredException(
      `${feature} need the message verifier, which is not registered.`,
    )
  }
  return container.make(MessageVerifier)
}

/** The purpose cookie values are encrypted with, so a value only decrypts under its own name. */
export function cookiePurpose(name: string): string {
  return `cookie:${name}`
}

import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from 'node:crypto'
import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers'

// A software passkey for tests: an EC P-256 key that answers WebAuthn ceremonies the way a
// browser and an authenticator would, so @simplewebauthn/server verifies real signatures.

const UP = 0x01 // user present
const UV = 0x04 // user verified
const AT = 0x40 // attested credential data follows

const b64 = (bytes: Uint8Array): string =>
  isoBase64URL.fromBuffer(new Uint8Array(bytes) as Uint8Array<ArrayBuffer>)

/** A browser's answer to registration options. */
export interface RegistrationAnswer {
  id: string
  rawId: string
  type: string
  response: { clientDataJSON: string; attestationObject: string; transports: string[] }
  clientExtensionResults: Record<string, never>
}

/** A browser's answer to authentication options. */
export interface AuthenticationAnswer {
  id: string
  rawId: string
  type: string
  response: {
    clientDataJSON: string
    authenticatorData: string
    signature: string
    userHandle: string
  }
  clientExtensionResults: Record<string, never>
}

interface Challenge {
  challenge: string
}

export class SoftAuthenticator {
  readonly credentialId: Buffer<ArrayBuffer> = randomBytes(16) as Buffer<ArrayBuffer>
  readonly #privateKey: KeyObject
  readonly #publicKey: KeyObject
  #counter = 0
  /** Leave user verification out, as a security key without a PIN would. */
  verifyUser = true

  constructor() {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    this.#privateKey = pair.privateKey
    this.#publicKey = pair.publicKey
  }

  /** The credential id as the browser sends it. */
  get id(): string {
    return b64(this.credentialId)
  }

  #cosePublicKey(): Uint8Array {
    const jwk = this.#publicKey.export({ format: 'jwk' }) as { x: string; y: string }
    return isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, isoBase64URL.toBuffer(jwk.x)],
        [-3, isoBase64URL.toBuffer(jwk.y)],
      ]),
    )
  }

  #authData(rpId: string, attested: boolean): Buffer {
    const flags = UP | (this.verifyUser ? UV : 0) | (attested ? AT : 0)
    const counter = Buffer.alloc(4)
    counter.writeUInt32BE(this.#counter)
    const parts = [createHash('sha256').update(rpId).digest(), Buffer.from([flags]), counter]
    if (attested) {
      const length = Buffer.alloc(2)
      length.writeUInt16BE(this.credentialId.length)
      parts.push(Buffer.alloc(16), length, this.credentialId, Buffer.from(this.#cosePublicKey()))
    }
    return Buffer.concat(parts)
  }

  #clientData(type: string, challenge: string, origin: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  }

  /** The answer to registration options (`navigator.credentials.create()`). */
  register(options: Challenge, origin: string, rpId: string): RegistrationAnswer {
    const attestationObject = isoCBOR.encode(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', this.#authData(rpId, true)],
      ]) as never,
    )
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64(this.#clientData('webauthn.create', options.challenge, origin)),
        attestationObject: b64(attestationObject),
        transports: ['internal'],
      },
      clientExtensionResults: {},
    }
  }

  /** The answer to authentication options (`navigator.credentials.get()`), signed. */
  authenticate(
    options: Challenge,
    origin: string,
    rpId: string,
    userId = '1',
  ): AuthenticationAnswer {
    this.#counter += 1
    const authData = this.#authData(rpId, false)
    const clientData = this.#clientData('webauthn.get', options.challenge, origin)
    const signature = createSign('sha256')
      .update(Buffer.concat([authData, createHash('sha256').update(clientData).digest()]))
      .sign(this.#privateKey)
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64(clientData),
        authenticatorData: b64(authData),
        signature: b64(signature),
        userHandle: b64(Buffer.from(userId)),
      },
      clientExtensionResults: {},
    }
  }

  /** Goes back in time, as a cloned key would. */
  rewindCounter(): void {
    this.#counter = 0
  }
}

import { Application, type ConfigPath, Exception } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { Model, type ModelClass, morphClassOf } from '@amphion/orm'
import { requireSession } from '@amphion/session'
import type * as WebAuthn from '@simplewebauthn/server'
import type { AuthUser, StatefulGuard } from './contracts.ts'
import { InvalidAuthConfigException } from './errors.ts'
import { AuthManager } from './manager.ts'
import { Passkey } from './models/passkey.ts'

// Passkeys (WebAuthn) through @simplewebauthn/server, an optional peer loaded on first use.
// Each ceremony stores its challenge in the session; a challenge works once, for 5 minutes.

/** The passkey response was invalid, expired or for another site (422). */
export class PasskeyException extends Exception {
  static override status = 422
  static override code: string | undefined = 'E_PASSKEY_INVALID'
}

/** Passkeys need the optional `@simplewebauthn/server` package. */
export class PasskeysNotInstalledException extends Exception {
  static override code: string | undefined = 'E_PASSKEYS_NOT_INSTALLED'
  static override help: string | undefined = 'Install it: npm install @simplewebauthn/server'
}

let library: Promise<typeof WebAuthn> | undefined

function webauthn(): Promise<typeof WebAuthn> {
  library ??= import('@simplewebauthn/server').catch((error: unknown) => {
    library = undefined
    throw new PasskeysNotInstalledException('Passkeys need @simplewebauthn/server.', {
      cause: error,
    })
  })
  return library
}

const CHALLENGE_KEY = 'passkeys.challenge'
const CHALLENGE_LIFETIME = 5 * 60 * 1000

interface StoredChallenge {
  kind: 'registration' | 'authentication'
  challenge: string
  at: number
}

/** The relying party: the site's name and id, and the origins allowed. */
export interface RelyingParty {
  name: string
  id: string
  origins: string[]
}

/**
 * The relying party from `config/auth.ts` (`passkeys`), else `app.url`. Development without
 * either uses the request's host; production refuses, since a client chooses its `Host`.
 */
export function relyingParty(ctx: HttpContext): RelyingParty {
  const app = Application.getInstance()
  const config = app?.make(AuthManager).config.passkeys
  const appUrl: unknown = app?.config.get('app.url' as ConfigPath)
  const appName: unknown = app?.config.get('app.name' as ConfigPath)
  const configured = typeof appUrl === 'string' && appUrl !== ''
  const pinned = config?.rpId !== undefined && (config?.origin.length ?? 0) > 0
  if (!configured && !pinned && (app?.isProduction() ?? false)) {
    throw new InvalidAuthConfigException(
      'Passkeys need app.url (or passkeys.rpId and origin) in production.',
      {
        help: "Set APP_URL to the app's public URL, such as https://example.com.",
      },
    )
  }
  const base = new URL(configured ? (appUrl as string) : ctx.request.root())
  return {
    name: config?.rpName ?? (typeof appName === 'string' ? appName : 'Amphion'),
    id: config?.rpId ?? base.hostname,
    origins: config?.origin.length ? [...(config?.origin ?? [])] : [base.origin],
  }
}

function storeChallenge(ctx: HttpContext, kind: StoredChallenge['kind'], challenge: string): void {
  requireSession(ctx).put(CHALLENGE_KEY, {
    kind,
    challenge,
    at: Date.now(),
  } satisfies StoredChallenge)
}

/** The stored challenge of this kind, removed so it works once; or a PasskeyException. */
function takeChallenge(ctx: HttpContext, kind: StoredChallenge['kind']): string {
  const stored = requireSession(ctx).pull<StoredChallenge | undefined>(CHALLENGE_KEY)
  if (
    stored === undefined ||
    stored.kind !== kind ||
    typeof stored.challenge !== 'string' ||
    Date.now() - stored.at > CHALLENGE_LIFETIME
  ) {
    throw new PasskeyException('The passkey request expired. Please try again.')
  }
  return stored.challenge
}

/** A user that can own passkeys: a model with an identifier. */
type PasskeyOwner = Model & { getAuthIdentifier(): unknown }

function ownerType(user: PasskeyOwner): string {
  return morphClassOf(user.constructor as ModelClass)
}

async function passkeysOf(user: PasskeyOwner): Promise<Passkey[]> {
  return (
    await Passkey.query()
      .where('owner_type', ownerType(user))
      .where('owner_id', user.getAuthIdentifier())
      .get()
  ).all()
}

/**
 * Options for `navigator.credentials.create()` (through `startRegistration()` of
 * `@simplewebauthn/browser`), for a logged-in user to add a passkey. User verification (a PIN
 * or biometric) is required, so a passkey is two factors on its own.
 */
export async function passkeyRegistrationOptions(
  ctx: HttpContext,
  user: PasskeyOwner,
): Promise<WebAuthn.PublicKeyCredentialCreationOptionsJSON> {
  const { generateRegistrationOptions } = await webauthn()
  const rp = relyingParty(ctx)
  const existing = await passkeysOf(user)
  const email = String(user.getAttribute('email') ?? user.getAuthIdentifier())
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: email,
    userID: new TextEncoder().encode(String(user.getAuthIdentifier())),
    attestationType: 'none',
    excludeCredentials: existing.map((passkey) => ({
      id: passkey.credential_id,
      transports: (passkey.transports ?? undefined) as
        | WebAuthn.AuthenticatorTransport[]
        | undefined,
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  storeChallenge(ctx, 'registration', options.challenge)
  return options
}

/**
 * Verifies the browser's answer to `passkeyRegistrationOptions()` and saves the passkey.
 * Throws `E_PASSKEY_INVALID` (422) when it does not verify.
 */
export async function registerPasskey(
  ctx: HttpContext,
  user: PasskeyOwner,
  response: WebAuthn.RegistrationResponseJSON,
  name = 'Passkey',
): Promise<Passkey> {
  const { verifyRegistrationResponse } = await webauthn()
  const { isoBase64URL } = await import('@simplewebauthn/server/helpers')
  const rp = relyingParty(ctx)
  const expectedChallenge = takeChallenge(ctx, 'registration')
  let result: WebAuthn.VerifiedRegistrationResponse
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.id,
      requireUserVerification: true,
    })
  } catch (error) {
    throw new PasskeyException('The passkey could not be verified.', { cause: error })
  }
  if (!result.verified) throw new PasskeyException('The passkey could not be verified.')
  const { credential, credentialBackedUp } = result.registrationInfo
  const passkey = new Passkey().forceFill({
    owner_type: ownerType(user),
    owner_id: user.getAuthIdentifier(),
    name: name.slice(0, 255),
    credential_id: credential.id,
    public_key: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? null,
    backed_up: credentialBackedUp,
  })
  await passkey.save()
  return passkey
}

/**
 * Options for `navigator.credentials.get()` (through `startAuthentication()`), to log in with a
 * passkey. No user is named: the browser offers the passkeys it has for this site.
 */
export async function passkeyAuthenticationOptions(
  ctx: HttpContext,
): Promise<WebAuthn.PublicKeyCredentialRequestOptionsJSON> {
  const { generateAuthenticationOptions } = await webauthn()
  const options = await generateAuthenticationOptions({
    rpID: relyingParty(ctx).id,
    userVerification: 'required',
  })
  storeChallenge(ctx, 'authentication', options.challenge)
  return options
}

/**
 * Verifies the browser's answer to `passkeyAuthenticationOptions()` and returns the passkey's
 * user, or throws `E_PASSKEY_INVALID`. The signature counter must grow (when the authenticator
 * keeps one), which catches cloned keys.
 */
export async function verifyPasskey(
  ctx: HttpContext,
  response: WebAuthn.AuthenticationResponseJSON,
): Promise<AuthUser> {
  const { verifyAuthenticationResponse } = await webauthn()
  const { isoBase64URL } = await import('@simplewebauthn/server/helpers')
  const rp = relyingParty(ctx)
  const expectedChallenge = takeChallenge(ctx, 'authentication')
  const passkey =
    typeof response?.id === 'string'
      ? await Passkey.query().where('credential_id', response.id).first()
      : undefined
  if (passkey === undefined) throw new PasskeyException('This passkey is not registered.')
  let result: WebAuthn.VerifiedAuthenticationResponse
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.id,
      credential: {
        id: passkey.credential_id,
        publicKey: isoBase64URL.toBuffer(passkey.public_key),
        counter: passkey.counter,
        transports: passkey.transports ?? undefined,
      },
      requireUserVerification: true,
    })
  } catch (error) {
    throw new PasskeyException('The passkey could not be verified.', { cause: error })
  }
  if (!result.verified) throw new PasskeyException('The passkey could not be verified.')
  passkey.counter = result.authenticationInfo.newCounter
  passkey.last_used_at = Temporal.Now.instant()
  await passkey.save()
  const user = await guardOf(ctx).getProvider().retrieveById(passkey.owner_id)
  // A passkey belongs to one model: never let another model's passkey log in as this one.
  if (
    !(user instanceof Model) ||
    morphClassOf(user.constructor as ModelClass) !== passkey.owner_type
  ) {
    throw new PasskeyException('This passkey does not belong to a user of this login.')
  }
  return user
}

/** Verifies a passkey and logs its user in with the session guard. */
export async function loginWithPasskey(
  ctx: HttpContext,
  response: WebAuthn.AuthenticationResponseJSON,
  remember = false,
): Promise<AuthUser> {
  const user = await verifyPasskey(ctx, response)
  await guardOf(ctx).login(user, remember)
  return user
}

function guardOf(ctx: HttpContext): StatefulGuard<AuthUser> & {
  getProvider(): { retrieveById(id: unknown): Promise<AuthUser | undefined> }
} {
  const guard = ctx.auth.guard() as Partial<StatefulGuard<AuthUser>> & { getProvider?: unknown }
  if (typeof guard.login !== 'function' || typeof guard.getProvider !== 'function') {
    throw new InvalidAuthConfigException('Passkey logins need a session guard.')
  }
  return guard as never
}

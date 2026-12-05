import { createHash, randomInt } from 'node:crypto'
import { Application } from '@amphion/core'
import { Encrypter } from '@amphion/encryption'
import { type HttpContext, RateLimiterService } from '@amphion/http'
import { Model, type ModelClass, morphClassOf } from '@amphion/orm'
import { requireSession, sessionOf } from '@amphion/session'
import { Secret, TOTP } from 'otpauth'
import type { AuthUser } from './contracts.ts'
import { InvalidAuthConfigException } from './errors.ts'
import type { SessionGuard } from './guards/session-guard.ts'
import { AuthManager } from './manager.ts'
import { safeEqual } from './providers/orm-user-provider.ts'

// Two-factor authentication with time-based one-time passwords (TOTP), like Laravel Fortify.
// The users table has three columns: two_factor_secret (encrypted), two_factor_recovery_codes
// (SHA-256 hashes, as JSON) and two_factor_confirmed_at.

/** The model columns two-factor authentication reads and writes. */
export interface TwoFactorUser {
  getAttribute(key: string): unknown
  setAttribute(key: string, value: unknown): unknown
  getAuthIdentifier(): unknown
  save(): Promise<boolean>
}

const SECRET_PURPOSE = 'two-factor-secret'
const RECOVERY_CODES = 8
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
/** How long a password-checked login may wait for its second factor. */
const CHALLENGE_LIFETIME = 10 * 60 * 1000

function app(): Application {
  const instance = Application.getInstance()
  if (instance === undefined) {
    throw new InvalidAuthConfigException('Two-factor authentication needs a running application.')
  }
  return instance
}

function encrypter(): Encrypter {
  return app().make(Encrypter)
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** A recovery code: two groups of 10 random letters and digits, about 103 bits. */
function recoveryCode(): string {
  const group = () =>
    Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return `${group()}-${group()}`
}

/** The user's base32 secret, decrypted, or `undefined`. */
export function twoFactorSecret(user: TwoFactorUser): string | undefined {
  const stored = user.getAttribute('two_factor_secret')
  if (typeof stored !== 'string' || stored === '') return undefined
  return encrypter().decryptString(stored, { purpose: SECRET_PURPOSE })
}

function totp(user: TwoFactorUser, secret: string, issuer?: string): TOTP {
  const configured = app().make(AuthManager).config.twoFactor.issuer
  const appName: unknown = app().config.get('app.name' as never)
  return new TOTP({
    issuer: issuer ?? configured ?? (typeof appName === 'string' ? appName : 'Amphion'),
    label: String(user.getAttribute('email') ?? user.getAuthIdentifier()),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  })
}

/**
 * Starts two-factor authentication: a new secret (encrypted at rest) and new recovery codes.
 * It counts once the user confirms a code from their app (`confirmTwoFactor`). Returns the
 * recovery codes in plain text: only their hashes are stored, so show them now.
 */
export async function enableTwoFactor(user: TwoFactorUser): Promise<string[]> {
  const secret = new Secret({ size: 20 }).base32
  user.setAttribute(
    'two_factor_secret',
    encrypter().encryptString(secret, { purpose: SECRET_PURPOSE }),
  )
  user.setAttribute('two_factor_confirmed_at', null)
  const codes = setRecoveryCodes(user)
  await user.save()
  return codes
}

function setRecoveryCodes(user: TwoFactorUser): string[] {
  const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode)
  user.setAttribute('two_factor_recovery_codes', JSON.stringify(codes.map(sha256)))
  return codes
}

/** Replaces the recovery codes. Returns the new ones in plain text, to show once. */
export async function regenerateRecoveryCodes(user: TwoFactorUser): Promise<string[]> {
  const codes = setRecoveryCodes(user)
  await user.save()
  return codes
}

/** The `otpauth://` URI for authenticator apps (shown as a QR code, or typed in). */
export function twoFactorOtpauthUrl(user: TwoFactorUser, issuer?: string): string {
  const secret = twoFactorSecret(user)
  if (secret === undefined) {
    throw new InvalidAuthConfigException('Two-factor authentication is not enabled for this user.')
  }
  return totp(user, secret, issuer).toString()
}

/**
 * True when the code from the user's app is valid now (or one 30-second step either side). A
 * code is accepted once: replaying it within its window fails.
 */
export async function verifyTwoFactorCode(user: TwoFactorUser, code: string): Promise<boolean> {
  const secret = twoFactorSecret(user)
  const token = code.replace(/\s+/g, '')
  if (secret === undefined || !/^\d{6}$/.test(token)) return false
  const delta = totp(user, secret).validate({ token, window: 1 })
  if (delta === null) return false
  const step = Math.floor(Date.now() / 30_000) + delta
  // Each user's code for one time step works once, through the rate limiter's store.
  const limiter = app().make(RateLimiterService)
  const uses = await limiter.hit(`two-factor:${String(user.getAuthIdentifier())}:${step}`, 120)
  return uses === 1
}

/** Confirms two-factor authentication with a first code. False when the code is wrong. */
export async function confirmTwoFactor(user: TwoFactorUser, code: string): Promise<boolean> {
  if (!(await verifyTwoFactorCode(user, code))) return false
  user.setAttribute('two_factor_confirmed_at', Temporal.Now.instant())
  await user.save()
  return true
}

/** Turns two-factor authentication off. */
export async function disableTwoFactor(user: TwoFactorUser): Promise<void> {
  user.setAttribute('two_factor_secret', null)
  user.setAttribute('two_factor_recovery_codes', null)
  user.setAttribute('two_factor_confirmed_at', null)
  await user.save()
}

/** True once two-factor authentication is enabled and confirmed. */
export function hasTwoFactor(user: TwoFactorUser): boolean {
  const confirmed = user.getAttribute('two_factor_confirmed_at')
  return twoFactorSecretSet(user) && confirmed !== null && confirmed !== undefined
}

function twoFactorSecretSet(user: TwoFactorUser): boolean {
  const stored = user.getAttribute('two_factor_secret')
  return typeof stored === 'string' && stored !== ''
}

function storedCodes(user: TwoFactorUser): string[] {
  const stored = user.getAttribute('two_factor_recovery_codes')
  if (typeof stored !== 'string') return []
  try {
    const codes = JSON.parse(stored) as unknown
    return Array.isArray(codes) ? codes.filter((code) => typeof code === 'string') : []
  } catch {
    return []
  }
}

/** The number of unused recovery codes. */
export function recoveryCodesLeft(user: TwoFactorUser): number {
  return storedCodes(user).length
}

/** Uses a recovery code: true when it matched one, which then stops working. */
export async function useRecoveryCode(user: TwoFactorUser, code: string): Promise<boolean> {
  const hash = sha256(code.trim().toLowerCase())
  const codes = storedCodes(user)
  // Compare with every code, so the time does not reveal which one matched.
  let match = -1
  codes.forEach((stored, index) => {
    if (safeEqual(stored, hash)) match = index
  })
  if (match === -1) return false
  codes.splice(match, 1)
  const remaining = JSON.stringify(codes)
  if (user instanceof Model) {
    // Only if the codes are still what we read: of two requests using the same code at once,
    // one changes the row and the other changes nothing, so the code works once.
    const before = user.getAttribute('two_factor_recovery_codes')
    const Class = user.constructor as ModelClass
    const changed = await Class.queryWithoutScopes()
      .whereKey(user.getKey())
      .where('two_factor_recovery_codes', before as string)
      .toBase()
      .update({ two_factor_recovery_codes: remaining })
    if (changed !== 1) return false
    user.setAttribute('two_factor_recovery_codes', remaining)
    user.syncOriginalAttribute('two_factor_recovery_codes')
    return true
  }
  user.setAttribute('two_factor_recovery_codes', remaining)
  await user.save()
  return true
}

// The login challenge -----------------------------------------------------------------------

interface ChallengeState {
  id: unknown
  /** The user's model, so the challenge never completes as another model with the same id. */
  type: string | undefined
  remember: boolean
  at: number
}

function modelType(user: unknown): string | undefined {
  return user instanceof Model ? morphClassOf(user.constructor as ModelClass) : undefined
}

/**
 * Remembers a user whose password was right but who still needs their second factor, like
 * Fortify's `login.id` session value. The user is not logged in until
 * `completeTwoFactorChallenge()`.
 */
export function startTwoFactorChallenge(ctx: HttpContext, user: AuthUser, remember = false): void {
  requireSession(ctx).put('login', {
    id: user.getAuthIdentifier(),
    type: modelType(user),
    remember,
    at: Date.now(),
  } satisfies ChallengeState)
}

/** The user waiting for their second factor, or `undefined` (none, or more than 10 minutes). */
export async function twoFactorChallengedUser(ctx: HttpContext): Promise<AuthUser | undefined> {
  const state = sessionOf(ctx)?.get<ChallengeState | undefined>('login')
  if (state === undefined || typeof state.at !== 'number') return undefined
  if (Date.now() - state.at > CHALLENGE_LIFETIME) return undefined
  const user = await guardOf(ctx).getProvider().retrieveById(state.id)
  if (user === undefined || modelType(user) !== state.type) return undefined
  return user
}

/**
 * Checks the second factor (a code from the app, or a recovery code) and logs the user in.
 * False when there is no challenge or the code is wrong.
 */
export async function completeTwoFactorChallenge(
  ctx: HttpContext,
  input: { code?: string | null; recoveryCode?: string | null },
): Promise<boolean> {
  const user = await twoFactorChallengedUser(ctx)
  if (user === undefined) return false
  const subject = user as unknown as TwoFactorUser
  const valid =
    typeof input.code === 'string' && input.code !== ''
      ? await verifyTwoFactorCode(subject, input.code)
      : typeof input.recoveryCode === 'string' && input.recoveryCode !== ''
        ? await useRecoveryCode(subject, input.recoveryCode)
        : false
  if (!valid) return false
  const session = requireSession(ctx)
  const remember = session.get<ChallengeState>('login').remember === true
  session.forget('login')
  await guardOf(ctx).login(user, remember)
  return true
}

function guardOf(ctx: HttpContext): SessionGuard {
  const guard = ctx.auth.guard() as Partial<SessionGuard>
  if (typeof guard.login !== 'function' || typeof guard.getProvider !== 'function') {
    throw new InvalidAuthConfigException('The two-factor challenge needs a session guard.')
  }
  return guard as SessionGuard
}

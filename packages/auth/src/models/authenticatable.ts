import { createHash } from 'node:crypto'
import { Application } from '@amphion/core'
import { UrlGenerator } from '@amphion/http'
import { Model, type MorphMany, morphMany, toInstant } from '@amphion/orm'
import type { AuthenticatableContract } from '../contracts.ts'
import { AuthManager } from '../manager.ts'
import { deliverLink, linkRoot } from '../notifications.ts'
import {
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  hasTwoFactor,
  recoveryCodesLeft,
  regenerateRecoveryCodes,
  twoFactorOtpauthUrl,
  useRecoveryCode,
  verifyTwoFactorCode,
} from '../two-factor.ts'
import { Passkey } from './passkey.ts'
import {
  generateTokenSecret,
  hashToken,
  type NewAccessToken,
  PersonalAccessToken,
} from './personal-access-token.ts'

/** The hash in an email verification link: SHA-256 of the email, so a link fits one address. */
export function emailVerificationHash(email: string): string {
  return createHash('sha256').update(email.toLowerCase()).digest('hex')
}

function urls(): UrlGenerator {
  const app = Application.getInstance()
  if (app === undefined) throw new TypeError('Links need a running application.')
  return app.make(UrlGenerator)
}

// The token a request authenticated with, per user object. Models are Proxies, so state that is
// not an attribute lives here instead of in a field.
const accessTokens = new WeakMap<object, PersonalAccessToken>()

/**
 * The base class of an app's `User` model, like Laravel's `Illuminate\Foundation\Auth\User`:
 *
 * ```ts
 * import { Authenticatable } from '@amphion/auth'
 *
 * export default class User extends Authenticatable {
 *   static fillable = ['name', 'email', 'password']
 *   static casts = { password: 'hashed', email_verified_at: 'datetime' } as const
 *   declare id: number
 *   declare email: string
 * }
 * ```
 *
 * It hides `password` and `remember_token` from JSON (a subclass that sets `static hidden`
 * should keep them), and adds API tokens (`createToken()`, `tokens()`, `tokenCan()`).
 */
export class Authenticatable extends Model implements AuthenticatableContract {
  static hidden: readonly string[] = ['password', 'remember_token']

  getAuthIdentifierName(): string {
    return this.getKeyName()
  }

  getAuthIdentifier(): unknown {
    return this.getKey()
  }

  getAuthPasswordName(): string {
    return 'password'
  }

  getAuthPassword(): string {
    const password = this.getAttribute(this.getAuthPasswordName())
    return typeof password === 'string' ? password : ''
  }

  getRememberToken(): string | null {
    const token = this.getAttribute(this.getRememberTokenName())
    return typeof token === 'string' && token !== '' ? token : null
  }

  setRememberToken(value: string): void {
    this.setAttribute(this.getRememberTokenName(), value)
  }

  getRememberTokenName(): string {
    return 'remember_token'
  }

  // Email verification (Laravel's MustVerifyEmail) -------------------------------------------

  /** The address verification links go to. */
  getEmailForVerification(): string {
    return String(this.getAttribute('email') ?? '')
  }

  /** True once the user clicked their verification link (`email_verified_at` is set). */
  hasVerifiedEmail(): boolean {
    const verified = this.getAttribute('email_verified_at')
    return verified !== null && verified !== undefined
  }

  /** Records that the email is verified. */
  async markEmailAsVerified(): Promise<boolean> {
    this.setAttribute('email_verified_at', Temporal.Now.instant())
    return this.save()
  }

  /**
   * Sends the verification link (`emailVerificationUrl()`). Until mail exists, it is written to
   * stderr when `app.debug` is on (and refused otherwise); override this method to send it.
   */
  async sendEmailVerificationNotification(): Promise<void> {
    deliverLink('Email verification', this.getEmailForVerification(), this.emailVerificationUrl())
  }

  /**
   * The verification link: a signed `verification.verify` URL that expires, on `app.url` (never
   * the request's host). Use it when you send the email yourself.
   */
  emailVerificationUrl(): string {
    const app = Application.getInstance()
    const expire = app?.make(AuthManager).config.verificationExpire ?? 3_600_000
    const root = linkRoot()
    return urls().temporarySignedRoute(
      'verification.verify' as never,
      expire,
      {
        id: String(this.getAuthIdentifier()),
        hash: emailVerificationHash(this.getEmailForVerification()),
      } as never,
      root === undefined ? {} : { root },
    )
  }

  // Password reset (Laravel's CanResetPassword) ----------------------------------------------

  /** The address password reset links go to. */
  getEmailForPasswordReset(): string {
    return String(this.getAttribute('email') ?? '')
  }

  /**
   * Sends the password reset link (`passwordResetUrl(token)`). Until mail exists, it is written
   * to stderr when `app.debug` is on (and refused otherwise); override this method to send it.
   */
  async sendPasswordResetNotification(token: string): Promise<void> {
    deliverLink('Password reset', this.getEmailForPasswordReset(), this.passwordResetUrl(token))
  }

  /**
   * The reset link: the `password.reset` route with the token and the email, on `app.url`
   * (never the request's host). Use it when you send the email yourself.
   */
  passwordResetUrl(token: string): string {
    const root = linkRoot()
    return urls().route(
      'password.reset' as never,
      { token, email: this.getEmailForPasswordReset() } as never,
      root === undefined ? {} : { root },
    )
  }

  // Two-factor authentication (Fortify's TwoFactorAuthenticatable) -----------------------------

  /** True once two-factor authentication is enabled and confirmed. */
  hasEnabledTwoFactorAuthentication(): boolean {
    return hasTwoFactor(this)
  }

  /**
   * Starts two-factor authentication: a new secret and recovery codes. Returns the codes in
   * plain text (only hashes are stored). It counts after `confirmTwoFactorAuthentication()`.
   */
  enableTwoFactorAuthentication(): Promise<string[]> {
    return enableTwoFactor(this)
  }

  /** Confirms two-factor authentication with a first code from the app. */
  confirmTwoFactorAuthentication(code: string): Promise<boolean> {
    return confirmTwoFactor(this, code)
  }

  /** Turns two-factor authentication off. */
  disableTwoFactorAuthentication(): Promise<void> {
    return disableTwoFactor(this)
  }

  /** The `otpauth://` URI for authenticator apps. */
  twoFactorOtpauthUrl(issuer?: string): string {
    return twoFactorOtpauthUrl(this, issuer)
  }

  /** True when the code from the app is valid now. A code works once. */
  verifyTwoFactorCode(code: string): Promise<boolean> {
    return verifyTwoFactorCode(this, code)
  }

  /** Uses a recovery code; true when it matched one, which then stops working. */
  useRecoveryCode(code: string): Promise<boolean> {
    return useRecoveryCode(this, code)
  }

  /** Replaces the recovery codes; returns the new ones in plain text, to show once. */
  regenerateRecoveryCodes(): Promise<string[]> {
    return regenerateRecoveryCodes(this)
  }

  /** The number of unused recovery codes. */
  recoveryCodesLeft(): number {
    return recoveryCodesLeft(this)
  }

  // Passkeys ---------------------------------------------------------------------------------

  /** The user's passkeys (the `passkeys` table, owned through `owner_type` and `owner_id`). */
  passkeys(): MorphMany<Passkey> {
    return morphMany(this, Passkey, 'owner')
  }

  // API tokens (Sanctum's HasApiTokens) --------------------------------------------------------

  /** The user's API tokens. */
  tokens(): MorphMany<PersonalAccessToken> {
    return morphMany(this, PersonalAccessToken, 'tokenable')
  }

  /**
   * Creates an API token. The plain text is in the result only: store it nowhere.
   *
   * ```ts
   * const { plainTextToken } = await user.createToken('cli', ['posts:write'])
   * ```
   */
  async createToken(
    name: string,
    abilities: readonly string[] = ['*'],
    expiresAt: Temporal.Instant | Date | null = null,
  ): Promise<NewAccessToken> {
    const secret = generateTokenSecret()
    const token = await this.tokens().create({
      name,
      token: hashToken(secret),
      abilities: [...abilities],
      expires_at: toInstant(expiresAt),
    })
    return { accessToken: token, plainTextToken: `${String(token.getKey())}|${secret}` }
  }

  /** The token this request authenticated with (the `token` guard), if any. */
  currentAccessToken(): PersonalAccessToken | undefined {
    return accessTokens.get(this)
  }

  /** Sets the token this request authenticated with. The `token` guard calls it. */
  withAccessToken(token: PersonalAccessToken): this {
    accessTokens.set(this, token)
    return this
  }

  /**
   * True when the request's token has the ability. A user authenticated another way (a
   * session) can do everything, as with Sanctum's first-party requests.
   */
  tokenCan(ability: string): boolean {
    const token = accessTokens.get(this)
    return token === undefined || token.can(ability)
  }

  /** True when the request's token lacks the ability. */
  tokenCant(ability: string): boolean {
    return !this.tokenCan(ability)
  }
}

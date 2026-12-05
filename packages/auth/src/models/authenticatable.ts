import { Model, type MorphMany, morphMany, toInstant } from '@amphion/orm'
import type { AuthenticatableContract } from '../contracts.ts'
import {
  generateTokenSecret,
  hashToken,
  type NewAccessToken,
  PersonalAccessToken,
} from './personal-access-token.ts'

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

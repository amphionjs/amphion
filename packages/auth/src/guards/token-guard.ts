import { parseDuration } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { Model, morphClassOf } from '@amphion/orm'
import type { AuthUser, Credentials, Guard, UserProvider } from '../contracts.ts'
import type { AuthManager } from '../manager.ts'
import { Authenticatable } from '../models/authenticatable.ts'
import { PersonalAccessToken } from '../models/personal-access-token.ts'

/**
 * Authenticates API requests with a personal access token in `Authorization: Bearer`, like
 * Laravel Sanctum. Tokens come from `user.createToken()`, are stored as SHA-256 hashes, can
 * expire, record `last_used_at`, and are revoked by deleting them, which takes effect at once.
 * `user.tokenCan('ability')` checks the request's token.
 */
export class TokenGuard implements Guard<AuthUser> {
  readonly name: string
  readonly #ctx: HttpContext
  readonly #provider: UserProvider<AuthUser>
  readonly #manager: AuthManager
  readonly #expiration: number | undefined
  #pending: Promise<AuthUser | undefined> | undefined
  #user: AuthUser | undefined

  constructor(
    name: string,
    ctx: HttpContext,
    provider: UserProvider<AuthUser>,
    manager: AuthManager,
    expiration?: string | number,
  ) {
    this.name = name
    this.#ctx = ctx
    this.#provider = provider
    this.#manager = manager
    this.#expiration = expiration === undefined ? undefined : parseDuration(expiration)
  }

  /** The user provider this guard reads users from. */
  getProvider(): UserProvider<AuthUser> {
    return this.#provider
  }

  user(): Promise<AuthUser | undefined> {
    this.#pending ??= this.#resolve()
    return this.#pending
  }

  async id(): Promise<unknown> {
    return (await this.user())?.getAuthIdentifier()
  }

  async check(): Promise<boolean> {
    return (await this.user()) !== undefined
  }

  async guest(): Promise<boolean> {
    return !(await this.check())
  }

  hasUser(): boolean {
    return this.#user !== undefined
  }

  getUser(): AuthUser | undefined {
    return this.#user
  }

  setUser(user: AuthUser): this {
    this.#user = user
    this.#pending = Promise.resolve(user)
    return this
  }

  /** True when `credentials.token` is a valid token. */
  async validate(credentials: Credentials): Promise<boolean> {
    const token = credentials.token
    return typeof token === 'string' && (await this.#userFor(token)) !== undefined
  }

  async #resolve(): Promise<AuthUser | undefined> {
    const plain = this.#ctx.request.bearerToken()
    const user = plain === undefined ? undefined : await this.#userFor(plain, true)
    this.#user = user
    if (user !== undefined) {
      await this.#manager.emit('authenticated', { guard: this.name, user })
    }
    return user
  }

  async #userFor(plain: string, touch = false): Promise<AuthUser | undefined> {
    const token = await PersonalAccessToken.findToken(plain)
    if (token === undefined || token.isExpired() || this.#expiredByConfig(token)) return undefined
    const user = await this.#provider.retrieveById(token.tokenable_id)
    // A token belongs to one model: never let a token of another model act as this one, whatever
    // the provider. Users that are not models cannot own tokens.
    if (
      !(user instanceof Model) ||
      morphClassOf(user.constructor as typeof Model) !== token.tokenable_type
    ) {
      return undefined
    }
    if (user instanceof Authenticatable) user.withAccessToken(token)
    if (touch) {
      token.last_used_at = Temporal.Now.instant()
      await token.saveQuietly()
    }
    return user
  }

  #expiredByConfig(token: PersonalAccessToken): boolean {
    if (this.#expiration === undefined || token.created_at === null) return false
    return token.created_at.epochMilliseconds + this.#expiration <= Date.now()
  }
}

import { parseDuration } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import type * as Jose from 'jose'
import type { JwtGuardConfig } from '../config.ts'
import type { AuthUser, Credentials, Guard, UserProvider } from '../contracts.ts'
import { InvalidAuthConfigException, JwtNotInstalledException } from '../errors.ts'
import type { AuthManager } from '../manager.ts'

let jose: Promise<typeof Jose> | undefined

/** Loads the optional `jose` package on first use. */
function loadJose(): Promise<typeof Jose> {
  jose ??= import('jose').catch((error: unknown) => {
    jose = undefined
    throw new JwtNotInstalledException('The jwt guard needs the jose package.', { cause: error })
  })
  return jose
}

/**
 * Authenticates with signed JSON Web Tokens in `Authorization: Bearer`, through `jose`.
 *
 * A JWT is valid until it expires: it cannot be revoked, so keep `ttl` short. Prefer the `token`
 * guard (revocable API tokens) unless another service must verify the tokens itself.
 *
 * ```ts
 * const token = await ctx.auth.guard<JwtGuard>('jwt').attempt({ email, password })
 * ```
 */
export class JwtGuard implements Guard<AuthUser> {
  readonly name: string
  readonly #ctx: HttpContext
  readonly #provider: UserProvider<AuthUser>
  readonly #manager: AuthManager
  readonly #secret: Uint8Array
  readonly #algorithm: string
  readonly #ttl: number
  readonly #issuer: string | undefined
  readonly #audience: string | undefined
  #pending: Promise<AuthUser | undefined> | undefined
  #user: AuthUser | undefined

  constructor(
    name: string,
    ctx: HttpContext,
    provider: UserProvider<AuthUser>,
    manager: AuthManager,
    config: JwtGuardConfig,
  ) {
    if (typeof config.secret !== 'string' || Buffer.byteLength(config.secret) < 32) {
      throw new InvalidAuthConfigException(
        `The jwt guard "${name}" needs a secret of at least 32 bytes.`,
        {
          help: 'Set `secret` in config/auth.ts, from an environment variable such as JWT_SECRET.',
        },
      )
    }
    this.name = name
    this.#ctx = ctx
    this.#provider = provider
    this.#manager = manager
    this.#secret = new TextEncoder().encode(config.secret)
    this.#algorithm = config.algorithm ?? 'HS256'
    this.#ttl = parseDuration(config.ttl ?? '1h')
    this.#issuer = config.issuer
    this.#audience = config.audience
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

  async validate(credentials: Credentials): Promise<boolean> {
    const user = await this.#provider.retrieveByCredentials(credentials)
    if (user !== undefined && (await this.#provider.validateCredentials(user, credentials))) {
      return true
    }
    if (user === undefined) await this.#manager.dummyCheck(credentials)
    return false
  }

  /** Checks the credentials and returns a token for the user, or false. */
  async attempt(credentials: Credentials): Promise<string | false> {
    const user = await this.#provider.retrieveByCredentials(credentials)
    if (user === undefined || !(await this.#provider.validateCredentials(user, credentials))) {
      if (user === undefined) await this.#manager.dummyCheck(credentials)
      return false
    }
    return this.login(user)
  }

  /** Returns a token for the user and authenticates them for this request. */
  async login(user: AuthUser): Promise<string> {
    const token = await this.tokenFor(user)
    this.setUser(user)
    await this.#manager.emit('login', { guard: this.name, user, remember: false })
    return token
  }

  /** A signed token for the user: `sub`, `iat` and `exp` (plus `iss` and `aud` when set). */
  async tokenFor(user: AuthUser): Promise<string> {
    const { SignJWT } = await loadJose()
    let jwt = new SignJWT({})
      .setProtectedHeader({ alg: this.#algorithm, typ: 'JWT' })
      .setSubject(String(user.getAuthIdentifier()))
      .setIssuedAt()
      .setExpirationTime(Math.floor((Date.now() + this.#ttl) / 1000))
    if (this.#issuer !== undefined) jwt = jwt.setIssuer(this.#issuer)
    if (this.#audience !== undefined) jwt = jwt.setAudience(this.#audience)
    return jwt.sign(this.#secret)
  }

  /** Forgets the user for this request. The token itself stays valid until it expires. */
  async logout(): Promise<void> {
    const user = await this.user()
    this.#user = undefined
    this.#pending = Promise.resolve(undefined)
    await this.#manager.emit('logout', { guard: this.name, user })
  }

  async #resolve(): Promise<AuthUser | undefined> {
    const token = this.#ctx.request.bearerToken()
    if (token === undefined) return undefined
    const { jwtVerify } = await loadJose()
    let subject: string | undefined
    try {
      const { payload } = await jwtVerify(token, this.#secret, {
        // Only the configured algorithm: never `none`, never a public-key confusion.
        algorithms: [this.#algorithm],
        ...(this.#issuer === undefined ? {} : { issuer: this.#issuer }),
        ...(this.#audience === undefined ? {} : { audience: this.#audience }),
        requiredClaims: ['sub', 'exp'],
      })
      subject = payload.sub
    } catch {
      return undefined
    }
    const user = subject === undefined ? undefined : await this.#provider.retrieveById(subject)
    this.#user = user
    if (user !== undefined) {
      await this.#manager.emit('authenticated', { guard: this.name, user })
    }
    return user
  }
}

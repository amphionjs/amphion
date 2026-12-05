import { createHash, randomBytes } from 'node:crypto'
import { parseDuration } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { requireSession, type Session, sessionOf } from '@amphion/session'
import type {
  AuthenticatableContract,
  AuthUser,
  Credentials,
  StatefulGuard,
  UserProvider,
} from '../contracts.ts'
import { withoutPasswords } from '../events.ts'
import type { AuthManager } from '../manager.ts'
import { safeEqual } from '../providers/orm-user-provider.ts'

/** SHA-256 of a password hash: enough to notice a change, without storing the hash itself. */
function fingerprint(user: AuthenticatableContract): string {
  return createHash('sha256').update(user.getAuthPassword()).digest('hex')
}

interface Recaller {
  id: string
  token: string
  fingerprint: string
}

/**
 * Logs users in with the session, like Laravel's `SessionGuard`.
 *
 * - **Login** regenerates the session (a new id and CSRF token), so an id planted before login is
 *   worthless, and stores the user's id.
 * - **"Remember me"** sets an encrypted `remember_<guard>` cookie with the user's id and
 *   `remember_token`; it logs the user back in once the session has expired.
 * - **A password change ends other sessions**: the session keeps a fingerprint of the password
 *   hash, and a session whose fingerprint no longer matches is logged out.
 * - **Logout** invalidates the session and cycles the remember token, which ends "remember me"
 *   on every device.
 */
export class SessionGuard implements StatefulGuard<AuthUser> {
  readonly name: string
  readonly #ctx: HttpContext
  readonly #provider: UserProvider<AuthUser>
  readonly #manager: AuthManager
  readonly #rememberDuration: number
  #pending: Promise<AuthUser | undefined> | undefined
  #user: AuthUser | undefined
  #viaRemember = false

  constructor(
    name: string,
    ctx: HttpContext,
    provider: UserProvider<AuthUser>,
    manager: AuthManager,
    rememberDuration: string | number = '400d',
  ) {
    this.name = name
    this.#ctx = ctx
    this.#provider = provider
    this.#manager = manager
    this.#rememberDuration = parseDuration(rememberDuration)
  }

  /** The session key that holds the user's id. */
  get loginKey(): string {
    return `login_${this.name}`
  }

  /** The cookie that holds the "remember me" token. */
  get recallerName(): string {
    return `remember_${this.name}`
  }

  get #fingerprintKey(): string {
    return `password_hash_${this.name}`
  }

  // Reading the user -------------------------------------------------------------------------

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

  /** True when the "remember me" cookie logged the user in during this request. */
  viaRemember(): boolean {
    return this.#viaRemember
  }

  async #resolve(): Promise<AuthUser | undefined> {
    const session = sessionOf(this.#ctx)
    // Routes without a session (the api group) have no session user.
    if (session === undefined) return undefined
    let user: AuthUser | undefined
    const id = session.get<unknown>(this.loginKey)
    if (id !== undefined && id !== null) {
      user = await this.#provider.retrieveById(id)
      if (user !== undefined && !this.#fingerprintMatches(session, user)) {
        // The password changed since this session logged in (logoutOtherDevices, a reset).
        session.forget(this.loginKey, this.#fingerprintKey)
        user = undefined
      }
      if (user !== undefined) await this.#manager.emit('authenticated', { guard: this.name, user })
    }
    if (user === undefined) {
      user = await this.#userFromRecaller()
      if (user !== undefined) {
        await this.#updateSession(session, user)
        this.#viaRemember = true
        await this.#manager.emit('login', { guard: this.name, user, remember: true })
      }
    }
    this.#user = user
    return user
  }

  #fingerprintMatches(session: Session, user: AuthUser): boolean {
    // login() always stores it, so a session without one is not trusted.
    const stored = session.get<unknown>(this.#fingerprintKey)
    return typeof stored === 'string' && safeEqual(stored, fingerprint(user))
  }

  #recaller(): Recaller | undefined {
    const value = this.#ctx.request.cookie<unknown>(this.recallerName)
    if (typeof value !== 'string') return undefined
    const parts = value.split('|')
    if (parts.length < 3) return undefined
    const fingerprintPart = parts.pop() as string
    const token = parts.pop() as string
    const id = parts.join('|')
    if (id === '' || token === '' || fingerprintPart === '') return undefined
    return { id, token, fingerprint: fingerprintPart }
  }

  async #userFromRecaller(): Promise<AuthUser | undefined> {
    const recaller = this.#recaller()
    if (recaller === undefined) return undefined
    const user = await this.#provider.retrieveByToken(recaller.id, recaller.token)
    if (user === undefined || !safeEqual(recaller.fingerprint, fingerprint(user))) {
      this.#forgetRecaller()
      return undefined
    }
    return user
  }

  // Logging in -------------------------------------------------------------------------------

  /** Logs in with credentials (`{ email, password }`). Returns false when they are wrong. */
  async attempt(credentials: Credentials, remember = false): Promise<boolean> {
    const safe = withoutPasswords(credentials)
    await this.#manager.emit('attempting', { guard: this.name, credentials: safe, remember })
    const user = await this.#validUser(credentials)
    if (user === undefined) return false
    if (this.#manager.config.rehashOnLogin) {
      await this.#provider.rehashPasswordIfRequired(user, credentials)
    }
    await this.login(user, remember)
    return true
  }

  /**
   * Logs in with credentials only when every callback agrees, like Laravel's `attemptWhen()`.
   * A callback that returns false (for example because the user still needs a second factor)
   * stops the login; `attemptWhen()` then returns false although the credentials were right.
   * Unlike Laravel, that fires no `failed` event: the password was right, and the callback
   * decides what happens next (such as the two-factor challenge).
   */
  async attemptWhen(
    credentials: Credentials,
    callbacks:
      | ((user: AuthUser) => boolean | Promise<boolean>)
      | readonly ((user: AuthUser) => boolean | Promise<boolean>)[],
    remember = false,
  ): Promise<boolean> {
    const safe = withoutPasswords(credentials)
    await this.#manager.emit('attempting', { guard: this.name, credentials: safe, remember })
    const user = await this.#validUser(credentials)
    if (user === undefined) return false
    for (const callback of typeof callbacks === 'function' ? [callbacks] : callbacks) {
      if (!(await callback(user))) return false
    }
    if (this.#manager.config.rehashOnLogin) {
      await this.#provider.rehashPasswordIfRequired(user, credentials)
    }
    await this.login(user, remember)
    return true
  }

  /** True when the credentials are valid, without logging in. */
  async validate(credentials: Credentials): Promise<boolean> {
    return (await this.#validUser(credentials)) !== undefined
  }

  /** Logs in for this request only, without the session. */
  async once(credentials: Credentials): Promise<boolean> {
    const user = await this.#validUser(credentials)
    if (user === undefined) return false
    this.setUser(user)
    return true
  }

  async #validUser(credentials: Credentials): Promise<AuthUser | undefined> {
    const user = await this.#provider.retrieveByCredentials(credentials)
    if (user !== undefined && (await this.#provider.validateCredentials(user, credentials))) {
      await this.#manager.emit('validated', { guard: this.name, user })
      return user
    }
    // Hash anyway when no user matched, so the response time does not reveal which emails exist.
    if (user === undefined) await this.#manager.dummyCheck(credentials)
    await this.#manager.emit('failed', {
      guard: this.name,
      user,
      credentials: withoutPasswords(credentials),
    })
    return undefined
  }

  /** Logs a user in. With `remember`, also sets the "remember me" cookie. */
  async login(user: AuthUser, remember = false): Promise<void> {
    await this.#updateSession(requireSession(this.#ctx), user)
    if (remember) {
      if (user.getRememberToken() === null) await this.#cycleRememberToken(user)
      this.#queueRecaller(user)
    }
    await this.#manager.emit('login', { guard: this.name, user, remember })
    this.setUser(user)
  }

  /** Logs in the user with this id. Returns the user, or false when none has it. */
  async loginUsingId(id: unknown, remember = false): Promise<AuthUser | false> {
    const user = await this.#provider.retrieveById(id)
    if (user === undefined) return false
    await this.login(user, remember)
    return user
  }

  /** Authenticates the user with this id for this request only. */
  async onceUsingId(id: unknown): Promise<AuthUser | false> {
    const user = await this.#provider.retrieveById(id)
    if (user === undefined) return false
    this.setUser(user)
    return user
  }

  async #updateSession(session: Session, user: AuthUser): Promise<void> {
    await session.regenerate(true)
    session.put(this.loginKey, user.getAuthIdentifier())
    session.put(this.#fingerprintKey, fingerprint(user))
  }

  async #cycleRememberToken(user: AuthUser): Promise<void> {
    await this.#provider.updateRememberToken(user, randomBytes(45).toString('base64url'))
  }

  #queueRecaller(user: AuthUser): void {
    const value = `${String(user.getAuthIdentifier())}|${user.getRememberToken()}|${fingerprint(user)}`
    this.#ctx.response.cookie(this.recallerName, value, { maxAge: this.#rememberDuration })
  }

  #forgetRecaller(): void {
    if (this.#ctx.request.cookie(this.recallerName) !== undefined) {
      this.#ctx.response.clearCookie(this.recallerName)
    }
  }

  // Logging out ------------------------------------------------------------------------------

  /**
   * Logs the user out: forgets them, deletes the "remember me" cookie, cycles their remember
   * token (ending "remember me" on every device) and invalidates the session.
   */
  async logout(): Promise<void> {
    const user = await this.user()
    const session = sessionOf(this.#ctx)
    session?.forget(this.loginKey, this.#fingerprintKey)
    // Also replaces a cookie queued earlier in this request.
    this.#ctx.response.clearCookie(this.recallerName)
    if (user !== undefined && user.getRememberToken() !== null) {
      await this.#cycleRememberToken(user)
    }
    await this.#manager.emit('logout', { guard: this.name, user })
    if (session !== undefined) await session.invalidate()
    this.#user = undefined
    this.#pending = Promise.resolve(undefined)
  }

  /**
   * Ends the user's sessions on other devices, like Laravel's `logoutOtherDevices()`: rehashes
   * the password (so other sessions' fingerprints stop matching) and cycles the remember token.
   * This device stays logged in. Returns false when the password is wrong.
   */
  async logoutOtherDevices(password: string): Promise<boolean> {
    const user = await this.user()
    if (user === undefined) return false
    const credentials = { [user.getAuthPasswordName()]: password }
    if (!(await this.#provider.validateCredentials(user, credentials))) return false
    await this.#provider.rehashPasswordIfRequired(user, credentials, true)
    requireSession(this.#ctx).put(this.#fingerprintKey, fingerprint(user))
    const remembered = this.#ctx.request.cookie(this.recallerName) !== undefined
    if (user.getRememberToken() !== null) {
      await this.#cycleRememberToken(user)
      if (remembered) this.#queueRecaller(user)
    }
    await this.#manager.emit('otherDeviceLogout', { guard: this.name, user })
    return true
  }
}

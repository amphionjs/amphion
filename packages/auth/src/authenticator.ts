import type { HttpContext } from '@amphion/http'
import type { AuthUser, Credentials, Guard, StatefulGuard } from './contracts.ts'
import { UnsupportedGuardMethodException } from './errors.ts'
import type { AuthManager } from './manager.ts'

/**
 * The authentication of one request: `ctx.auth`, and what the `Auth` facade reaches. It builds
 * each guard once per request and forwards to the default guard, like Laravel's `Auth`:
 *
 * ```ts
 * if (await ctx.auth.attempt({ email, password }, remember)) {
 *   return response.redirect().intended('/dashboard')
 * }
 * const user = await ctx.auth.user()
 * const apiUser = await ctx.auth.guard('api').user()
 * ```
 */
export class Authenticator {
  readonly #ctx: HttpContext
  readonly #manager: AuthManager
  readonly #guards = new Map<string, Guard<AuthUser>>()
  #default: string

  constructor(ctx: HttpContext, manager: AuthManager) {
    this.#ctx = ctx
    this.#manager = manager
    this.#default = manager.getDefaultDriver()
  }

  /** A guard by name (the default one without a name). */
  guard<G extends Guard<AuthUser> = Guard<AuthUser>>(name: string = this.#default): G {
    let guard = this.#guards.get(name)
    if (guard === undefined) {
      guard = this.#manager.createGuard(name, this.#ctx)
      this.#guards.set(name, guard)
    }
    return guard as G
  }

  /** Makes a guard the default for the rest of this request. The `auth` middleware calls it. */
  shouldUse(name: string): this {
    this.#default = name
    return this
  }

  /** The name of this request's default guard. */
  getDefaultDriver(): string {
    return this.#default
  }

  // The default guard ------------------------------------------------------------------------

  /** The authenticated user, or `undefined`. */
  user(): Promise<AuthUser | undefined> {
    return this.guard().user()
  }

  /** The user's identifier, or `undefined`. */
  id(): Promise<unknown> {
    return this.guard().id()
  }

  /** True when a user is authenticated. */
  check(): Promise<boolean> {
    return this.guard().check()
  }

  /** True when no user is authenticated. */
  guest(): Promise<boolean> {
    return this.guard().guest()
  }

  /** True when the credentials are valid, without logging in. */
  validate(credentials: Credentials): Promise<boolean> {
    return this.guard().validate(credentials)
  }

  /** True when the user was already resolved. */
  hasUser(): boolean {
    return this.guard().hasUser()
  }

  /** The user already resolved, without resolving it. */
  getUser(): AuthUser | undefined {
    return this.guard().getUser()
  }

  /** Sets the user for this request. */
  setUser(user: AuthUser): this {
    this.guard().setUser(user)
    return this
  }

  /** Logs in with credentials. False when they are wrong. */
  attempt(credentials: Credentials, remember = false): Promise<boolean> {
    return this.#stateful('attempt').attempt(credentials, remember)
  }

  /** Logs in with credentials only when every callback agrees (Laravel's `attemptWhen()`). */
  attemptWhen(
    credentials: Credentials,
    callbacks:
      | ((user: AuthUser) => boolean | Promise<boolean>)
      | readonly ((user: AuthUser) => boolean | Promise<boolean>)[],
    remember = false,
  ): Promise<boolean> {
    const guard = this.#stateful('attemptWhen') as StatefulGuard<AuthUser> & {
      attemptWhen(credentials: Credentials, callbacks: unknown, remember: boolean): Promise<boolean>
    }
    return guard.attemptWhen(credentials, callbacks, remember)
  }

  /** Authenticates with credentials for this request only. */
  once(credentials: Credentials): Promise<boolean> {
    return this.#stateful('once').once(credentials)
  }

  /** Logs a user in. */
  login(user: AuthUser, remember = false): Promise<void> {
    return this.#stateful('login').login(user, remember)
  }

  /** Logs in the user with this id. */
  loginUsingId(id: unknown, remember = false): Promise<AuthUser | false> {
    return this.#stateful('loginUsingId').loginUsingId(id, remember)
  }

  /** Authenticates the user with this id for this request only. */
  onceUsingId(id: unknown): Promise<AuthUser | false> {
    return this.#stateful('onceUsingId').onceUsingId(id)
  }

  /** True when the "remember me" cookie logged the user in. */
  viaRemember(): boolean {
    return this.#stateful('viaRemember').viaRemember()
  }

  /** Logs the user out. */
  logout(): Promise<void> {
    return this.#stateful('logout').logout()
  }

  /** Ends the user's sessions on other devices. False when the password is wrong. */
  logoutOtherDevices(password: string): Promise<boolean> {
    const guard = this.#stateful('logoutOtherDevices') as StatefulGuard<AuthUser> & {
      logoutOtherDevices?: (password: string) => Promise<boolean>
    }
    if (typeof guard.logoutOtherDevices !== 'function') {
      throw new UnsupportedGuardMethodException(
        `The "${this.#default}" guard cannot log out other devices.`,
      )
    }
    return guard.logoutOtherDevices(password)
  }

  #stateful(method: string): StatefulGuard<AuthUser> {
    const guard = this.guard() as unknown as Record<string, unknown>
    if (typeof guard[method] !== 'function') {
      throw new UnsupportedGuardMethodException(
        `The "${this.#default}" guard does not support ${method}().`,
        { help: 'Use a guard with the session driver, or call the guard directly.' },
      )
    }
    return guard as unknown as StatefulGuard<AuthUser>
  }
}

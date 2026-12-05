/**
 * What a guard needs from a user, like Laravel's `Authenticatable` contract. The ORM base class
 * `Authenticatable` implements it; a custom user provider may return any object that does.
 */
export interface AuthenticatableContract {
  /** The name of the identifier column, usually `id`. */
  getAuthIdentifierName(): string
  /** The user's identifier. */
  getAuthIdentifier(): unknown
  /** The name of the password column, usually `password`. */
  getAuthPasswordName(): string
  /** The stored password hash. */
  getAuthPassword(): string
  /** The "remember me" token, or `null`. */
  getRememberToken(): string | null
  /** Sets the "remember me" token. */
  setRememberToken(value: string): void
  /** The name of the "remember me" column, usually `remember_token`. */
  getRememberTokenName(): string
}

/** Login credentials: a password plus the columns that find the user, such as `email`. */
export type Credentials = Readonly<Record<string, unknown>>

/**
 * Finds users for the guards, like Laravel's `UserProvider`. Register your own with
 * `Auth.provider(name, (config, app) => provider)`.
 */
export interface UserProvider<U extends AuthenticatableContract = AuthenticatableContract> {
  retrieveById(id: unknown): Promise<U | undefined>
  /** The user whose "remember me" token matches (compared in constant time). */
  retrieveByToken(id: unknown, token: string): Promise<U | undefined>
  updateRememberToken(user: U, token: string): Promise<void>
  /** The user matching every credential except the password, or `undefined`. */
  retrieveByCredentials(credentials: Credentials): Promise<U | undefined>
  /** True when the credentials' password matches the user's hash. */
  validateCredentials(user: U, credentials: Credentials): Promise<boolean>
  /** Rehashes the password when its hash is outdated (or always, with `force`). */
  rehashPasswordIfRequired(user: U, credentials: Credentials, force?: boolean): Promise<void>
}

/**
 * A guard decides who makes a request, like Laravel's `Guard` contract. Reading the user is
 * async, because it may need the database; `getUser()` returns what was already resolved.
 */
export interface Guard<U extends AuthenticatableContract = AuthenticatableContract> {
  /** The guard's name in config/auth.ts. */
  readonly name: string
  /** The authenticated user, resolved on first call. */
  user(): Promise<U | undefined>
  /** The user's identifier. */
  id(): Promise<unknown>
  /** True when a user is authenticated. */
  check(): Promise<boolean>
  /** True when no user is authenticated. */
  guest(): Promise<boolean>
  /** True when the credentials are valid, without logging in. */
  validate(credentials: Credentials): Promise<boolean>
  /** True when a user was already resolved (or set). */
  hasUser(): boolean
  /** The user already resolved, without resolving it. */
  getUser(): U | undefined
  /** Sets the user for this request. */
  setUser(user: U): this
}

/** A guard that keeps users logged in across requests (the session guard). */
export interface StatefulGuard<U extends AuthenticatableContract = AuthenticatableContract>
  extends Guard<U> {
  attempt(credentials: Credentials, remember?: boolean): Promise<boolean>
  once(credentials: Credentials): Promise<boolean>
  login(user: U, remember?: boolean): Promise<void>
  loginUsingId(id: unknown, remember?: boolean): Promise<U | false>
  onceUsingId(id: unknown): Promise<U | false>
  viaRemember(): boolean
  logout(): Promise<void>
}

/**
 * The type of the logged-in user. An app sets it once, so `ctx.auth.user()` returns its model:
 *
 * ```ts
 * // types/auth.ts
 * import type User from '#app/Models/User.ts'
 *
 * declare module '@amphion/auth' {
 *   interface AuthenticatesAs {
 *     user: User
 *   }
 * }
 * ```
 */
// biome-ignore lint/suspicious/noEmptyInterface: apps fill it in by declaration merging
export interface AuthenticatesAs {}

/** The app's user type (see {@link AuthenticatesAs}), or the contract. */
export type AuthUser = AuthenticatesAs extends { user: infer U extends AuthenticatableContract }
  ? U
  : AuthenticatableContract

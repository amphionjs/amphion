import type { AuthUser, Credentials } from './contracts.ts'

/**
 * The auth events and their payloads, like Laravel's `Illuminate\Auth\Events`. Listen with
 * `Auth.on('login', ({ user }) => ...)`. Credentials never include passwords.
 */
export interface AuthEvents {
  /** Before credentials are checked. */
  attempting: { guard: string; credentials: Credentials; remember: boolean }
  /** The credentials were valid; the user is about to log in. */
  validated: { guard: string; user: AuthUser }
  /** The credentials were wrong (the user is `undefined` when none matched). */
  failed: { guard: string; user: AuthUser | undefined; credentials: Credentials }
  /** A user logged in (`remember` is true when the "remember me" cookie did it). */
  login: { guard: string; user: AuthUser; remember: boolean }
  /** A request was authenticated (from the session or a token). */
  authenticated: { guard: string; user: AuthUser }
  /** A user logged out. */
  logout: { guard: string; user: AuthUser | undefined }
  /** A user ended their sessions on other devices. */
  otherDeviceLogout: { guard: string; user: AuthUser }
  /** Too many login attempts (fired by the login code, with the throttle). */
  lockout: { guard: string; credentials: Credentials }
  /** A user registered (fired by the registration code). */
  registered: { user: AuthUser }
  /** A user verified their email. */
  verified: { user: AuthUser }
  /** A user reset their password with a reset link. */
  passwordReset: { user: AuthUser }
}

export type AuthEventName = keyof AuthEvents

export type AuthListener<E extends AuthEventName> = (payload: AuthEvents[E]) => void | Promise<void>

/** Credentials without any key that looks like a password, for events and logs. */
export function withoutPasswords(credentials: Credentials): Credentials {
  return Object.fromEntries(
    Object.entries(credentials).filter(([key]) => !key.toLowerCase().includes('password')),
  )
}

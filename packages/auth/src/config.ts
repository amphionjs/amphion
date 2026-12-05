import type { Duration } from '@amphion/http'
import type { ModelClass } from '@amphion/orm'

/** A model class, or a function that imports it (which avoids import cycles in config files). */
export type ModelReference =
  | ModelClass
  | (() => ModelClass | Promise<ModelClass | { default: ModelClass }>)

/** The `session` guard: users log in with a form, and a cookie keeps them logged in. */
export interface SessionGuardConfig {
  driver: 'session'
  provider: string
  /** How long a "remember me" cookie lasts. Default `'400d'` (Laravel's). */
  rememberDuration?: Duration
}

/** The `token` guard: API tokens (`Authorization: Bearer ...`), like Laravel Sanctum. */
export interface TokenGuardConfig {
  driver: 'token'
  provider: string
  /** Tokens expire this long after creation, whatever their own expiry. Default: never. */
  expiration?: Duration
}

/** The `jwt` guard: signed JSON Web Tokens, through the optional `jose` package. */
export interface JwtGuardConfig {
  driver: 'jwt'
  provider: string
  /** The signing secret: at least 32 bytes. Keep it in `.env` (`JWT_SECRET`). */
  secret: string | undefined
  /** Default `HS256`. */
  algorithm?: 'HS256' | 'HS384' | 'HS512'
  /** How long a token is valid. Default `'1h'`. */
  ttl?: Duration
  issuer?: string
  audience?: string
}

/** A guard of a custom driver (`Auth.extend()`). */
export interface CustomGuardConfig {
  driver: string
  provider?: string
  [option: string]: unknown
}

export type GuardConfig = SessionGuardConfig | TokenGuardConfig | JwtGuardConfig | CustomGuardConfig

/** The `orm` user provider: users are rows of a model. */
export interface OrmProviderConfig {
  driver: 'orm'
  model: ModelReference
}

/** A provider of a custom driver (`Auth.provider()`). */
export interface CustomProviderConfig {
  driver: string
  [option: string]: unknown
}

export type ProviderConfig = OrmProviderConfig | CustomProviderConfig

/** A password reset broker, like Laravel's `passwords.users`. */
export interface PasswordBrokerConfig {
  /** The user provider. Default `users`. */
  provider?: string
  /** The table of reset tokens. Default `password_reset_tokens`. */
  table?: string
  /** How long a reset link works. Default `'60m'`. */
  expire?: Duration
  /** How long a user waits before another link. Default `'60s'`. */
  throttle?: Duration
}

/** `config/auth.ts`, like Laravel's `config/auth.php`. */
export interface AuthConfig {
  defaults?: {
    /** The guard `ctx.auth` and `Auth` use when no guard is named. Default `web`. */
    guard?: string
    /** The password broker `Password` uses. Default `users`. */
    passwords?: string
  }
  guards?: Record<string, GuardConfig>
  providers?: Record<string, ProviderConfig>
  /**
   * Rehash a password at login when its hash is outdated (another algorithm or cost). Default
   * `true`, like Laravel 11's `hashing.rehash_on_login`.
   */
  rehashOnLogin?: boolean
  /** Password reset brokers. Default: `users`, with Laravel's settings. */
  passwords?: Record<string, PasswordBrokerConfig>
  /** How long `password.confirm` trusts a confirmed password. Default `'3h'`. */
  passwordTimeout?: Duration
  /** How long an email verification link works. Default `'60m'`. */
  verificationExpire?: Duration
  /** Two-factor authentication (TOTP). */
  twoFactor?: {
    /** The issuer authenticator apps show. Default: `app.name`. */
    issuer?: string
  }
  /** Passkeys (WebAuthn). */
  passkeys?: {
    /** The name authenticators show. Default: `app.name`. */
    rpName?: string
    /** The relying party id: your domain. Default: the host of `app.url`. */
    rpId?: string
    /** The origins allowed to use passkeys. Default: `app.url`'s origin. */
    origin?: string | readonly string[]
  }
}

/**
 * Types `config/auth.ts`:
 *
 * ```ts
 * // config/auth.ts
 * import { defineAuthConfig } from '@amphion/auth'
 * import env from '#bootstrap/env.ts'
 *
 * export default defineAuthConfig({
 *   defaults: { guard: 'web' },
 *   guards: {
 *     web: { driver: 'session', provider: 'users' },
 *     api: { driver: 'token', provider: 'users' },
 *   },
 *   providers: {
 *     users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
 *   },
 * })
 * ```
 */
export function defineAuthConfig<const T extends AuthConfig>(config: T): T {
  return config
}

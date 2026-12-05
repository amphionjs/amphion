import type { Duration } from '@amphion/http'

/** The built-in session drivers. */
export type SessionDriverName = 'cookie' | 'database' | 'memory'

/** `config/session.ts`, like Laravel's `config/session.php`. */
export interface SessionConfig {
  /** Where session data is kept. Default `cookie`. */
  driver?: SessionDriverName | (string & {})
  /** How long an idle session lives: milliseconds or a duration such as `'2h'`. Default `'120m'`. */
  lifetime?: Duration
  /** End the session when the browser closes (a cookie without `Max-Age`). Default `false`. */
  expireOnClose?: boolean
  /** The session cookie's name. Default `amphion_session`. */
  cookie?: string
  /** The cookie's path. Default `/`. */
  path?: string
  /** The cookie's domain. Default: the current host only. */
  domain?: string
  /** Send the cookie over HTTPS only. Default: on in production and on HTTPS requests. */
  secure?: boolean
  /** Hide the cookie from scripts. Default `true`. */
  httpOnly?: boolean
  /** Default `'lax'`. */
  sameSite?: 'lax' | 'strict' | 'none'
  /** CHIPS: partition the cookie by the top-level site. */
  partitioned?: boolean
  /** The database connection of the `database` driver. Default: the default connection. */
  connection?: string
  /** The table of the `database` driver. Default `sessions`. */
  table?: string
  /**
   * The chance that a request removes expired sessions (`database` and `memory` drivers):
   * `[2, 100]` is 2 in 100 requests, as in Laravel.
   */
  lottery?: readonly [number, number]
}

/**
 * Types `config/session.ts`:
 *
 * ```ts
 * // config/session.ts
 * import { defineSessionConfig } from '@amphion/session'
 * import env from '#bootstrap/env.ts'
 *
 * export default defineSessionConfig({
 *   driver: env.get('SESSION_DRIVER'),
 *   lifetime: '120m',
 *   cookie: 'myapp_session',
 * })
 * ```
 */
export function defineSessionConfig<const T extends SessionConfig>(config: T): T {
  return config
}

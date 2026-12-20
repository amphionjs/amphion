import { createHash, randomBytes } from 'node:crypto'
import { Application } from '@amphion/core'
import { type Connection, DatabaseManager, formatDateTime } from '@amphion/database'
import { toInstant } from '@amphion/orm'
import type { AuthUser, Credentials, UserProvider } from './contracts.ts'
import { InvalidAuthConfigException } from './errors.ts'
import { AuthManager } from './manager.ts'
import { safeEqual } from './providers/orm-user-provider.ts'

/** The answers of the password broker, as in Laravel (`Password::RESET_LINK_SENT`...). */
export const PasswordStatus = {
  RESET_LINK_SENT: 'passwords.sent',
  PASSWORD_RESET: 'passwords.reset',
  INVALID_USER: 'passwords.user',
  INVALID_TOKEN: 'passwords.token',
  RESET_THROTTLED: 'passwords.throttled',
} as const

export type PasswordStatusValue = (typeof PasswordStatus)[keyof typeof PasswordStatus]

/** Laravel's English messages for each status (`lang/en/passwords.php`). */
const MESSAGES: Record<PasswordStatusValue, string> = {
  'passwords.sent': 'We have emailed your password reset link.',
  'passwords.reset': 'Your password has been reset.',
  'passwords.user': "We can't find a user with that email address.",
  'passwords.token': 'This password reset token is invalid.',
  'passwords.throttled': 'Please wait before retrying.',
}

/** Where `@amphion/translation` puts its translator, found without depending on it. */
const TRANSLATOR_KEY = Symbol.for('amphion.translation.translator')

/**
 * The message for a status in the current locale: the app's `lang/<locale>/passwords.json` when
 * `@amphion/translation` is installed, else Laravel's English.
 */
function statusMessage(status: PasswordStatusValue): string {
  const app = Application.getInstance()
  const translator = app?.bound(TRANSLATOR_KEY)
    ? (app.make(TRANSLATOR_KEY) as {
        translate(key: string, params: Record<string, unknown>): string | undefined
      })
    : undefined
  return translator?.translate(status, {}) ?? MESSAGES[status]
}

/** What the broker needs from a user. `Authenticatable` has it. */
export interface CanResetPassword {
  getEmailForPasswordReset(): string
  sendPasswordResetNotification(token: string): Promise<void>
}

/** Credentials for a reset: the email (and other columns), the token and the new password. */
export type ResetCredentials = Credentials & { token?: unknown; password?: unknown }

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function canReset(user: unknown): user is AuthUser & CanResetPassword {
  const candidate = user as Partial<CanResetPassword>
  return (
    typeof candidate.getEmailForPasswordReset === 'function' &&
    typeof candidate.sendPasswordResetNotification === 'function'
  )
}

/**
 * Sends password reset links and resets passwords, like Laravel's `PasswordBroker`. Tokens are
 * 64 random hex characters; the table keeps their SHA-256, one per email, and they expire
 * (`expire`, default 60 minutes). A user can ask for a new link once a minute (`throttle`).
 */
export class PasswordBroker {
  readonly #provider: UserProvider<AuthUser>
  readonly #connection: () => Connection
  readonly #table: string
  readonly #expire: number
  readonly #throttle: number
  readonly #events: AuthManager | undefined

  constructor(options: {
    provider: UserProvider<AuthUser>
    connection: () => Connection
    table: string
    expire: number
    throttle: number
    events?: AuthManager
  }) {
    this.#provider = options.provider
    this.#connection = options.connection
    this.#table = options.table
    this.#expire = options.expire
    this.#throttle = options.throttle
    this.#events = options.events
  }

  /**
   * Sends a reset link to the user matching the credentials (usually `{ email }`). The link
   * goes through `user.sendPasswordResetNotification(token)`, or `callback` when given.
   */
  async sendResetLink(
    credentials: Credentials,
    callback?: (user: AuthUser, token: string) => void | Promise<void>,
  ): Promise<PasswordStatusValue> {
    const user = await this.getUser(credentials)
    if (user === undefined) return PasswordStatus.INVALID_USER
    if (await this.recentlyCreatedToken(user)) return PasswordStatus.RESET_THROTTLED
    const token = await this.createToken(user)
    if (callback !== undefined) await callback(user, token)
    else await user.sendPasswordResetNotification(token)
    return PasswordStatus.RESET_LINK_SENT
  }

  /**
   * Resets the password when the token is valid: `callback` sets and saves the new password.
   * The token is then deleted, so a link works once.
   */
  async reset(
    credentials: ResetCredentials,
    callback: (user: AuthUser, password: string) => void | Promise<void>,
  ): Promise<PasswordStatusValue> {
    const user = await this.getUser(credentials)
    if (user === undefined) return PasswordStatus.INVALID_USER
    const token = credentials.token
    if (typeof token !== 'string' || !(await this.tokenExists(user, token))) {
      return PasswordStatus.INVALID_TOKEN
    }
    await callback(user, String(credentials.password ?? ''))
    await this.deleteToken(user)
    await this.#events?.emit('passwordReset', { user })
    return PasswordStatus.PASSWORD_RESET
  }

  /** The user for the credentials, without the token and the passwords. */
  async getUser(credentials: Credentials): Promise<(AuthUser & CanResetPassword) | undefined> {
    const lookup = Object.fromEntries(
      Object.entries(credentials).filter(
        ([key]) => key !== 'token' && !key.toLowerCase().includes('password'),
      ),
    )
    const user = await this.#provider.retrieveByCredentials(lookup)
    if (user === undefined) return undefined
    if (!canReset(user)) {
      throw new InvalidAuthConfigException(
        'Password resets need a user model that extends Authenticatable.',
      )
    }
    return user
  }

  /** Makes a new token for the user, replacing any older one. Returns it in plain text. */
  async createToken(user: CanResetPassword): Promise<string> {
    const email = user.getEmailForPasswordReset()
    const token = randomBytes(32).toString('hex')
    await this.deleteToken(user)
    await this.#query().insert({
      email,
      token: sha256(token),
      created_at: formatDateTime(new Date()),
    })
    return token
  }

  /** True when the token is the user's, and not expired. Compared in constant time. */
  async tokenExists(user: CanResetPassword, token: string): Promise<boolean> {
    const row = await this.#row(user)
    if (row === undefined || this.#age(row) > this.#expire) return false
    return safeEqual(String(row.token), sha256(token))
  }

  /** True when the user got a link within the throttle time. */
  async recentlyCreatedToken(user: CanResetPassword): Promise<boolean> {
    if (this.#throttle <= 0) return false
    const row = await this.#row(user)
    return row !== undefined && this.#age(row) < this.#throttle
  }

  /** Deletes the user's token. */
  async deleteToken(user: CanResetPassword): Promise<void> {
    await this.#query().where('email', user.getEmailForPasswordReset()).delete()
  }

  /** Deletes every expired token. */
  async deleteExpired(): Promise<void> {
    await this.#query()
      .where('created_at', '<', formatDateTime(new Date(Date.now() - this.#expire)))
      .delete()
  }

  /** The message for a status, translated when `@amphion/translation` is installed. */
  message(status: PasswordStatusValue): string {
    return statusMessage(status)
  }

  #query() {
    return this.#connection().table(this.#table)
  }

  async #row(user: CanResetPassword): Promise<{ token: unknown; created_at: unknown } | undefined> {
    return (await this.#query()
      .where('email', user.getEmailForPasswordReset())
      .first(['token', 'created_at'])) as { token: unknown; created_at: unknown } | undefined
  }

  /** Milliseconds since the row was created; an unreadable date counts as expired. */
  #age(row: { created_at: unknown }): number {
    let created: Temporal.Instant | null
    try {
      created = toInstant(row.created_at)
    } catch {
      created = null
    }
    return created === null ? Number.POSITIVE_INFINITY : Date.now() - created.epochMilliseconds
  }
}

function manager(): AuthManager {
  const app = Application.getInstance()
  if (!app?.bound(AuthManager)) {
    throw new InvalidAuthConfigException('Password resets need AuthServiceProvider.')
  }
  return app.make(AuthManager)
}

/** The password broker with this name in `config/auth.ts` (`passwords`). */
export function passwordBroker(name?: string): PasswordBroker {
  const auth = manager()
  const brokerName = name ?? auth.config.defaultPasswords
  const config = auth.config.passwords[brokerName]
  if (config === undefined) {
    throw new InvalidAuthConfigException(`There is no password broker named "${brokerName}".`)
  }
  const app = Application.getInstance() as Application
  return new PasswordBroker({
    provider: auth.createUserProvider(config.provider),
    connection: () => app.make(DatabaseManager).connection(),
    table: config.table,
    expire: config.expire,
    throttle: config.throttle,
    events: auth,
  })
}

/**
 * Password resets, like Laravel's `Password` facade:
 *
 * ```ts
 * const status = await Password.sendResetLink({ email })
 * if (status === Password.RESET_LINK_SENT) ...
 * ```
 */
export const Password: typeof PasswordStatus & {
  broker(name?: string): PasswordBroker
  sendResetLink: PasswordBroker['sendResetLink']
  reset: PasswordBroker['reset']
  createToken: PasswordBroker['createToken']
  tokenExists: PasswordBroker['tokenExists']
  deleteToken: PasswordBroker['deleteToken']
  message: PasswordBroker['message']
} = {
  ...PasswordStatus,
  broker: passwordBroker,
  sendResetLink: (credentials, callback) => passwordBroker().sendResetLink(credentials, callback),
  reset: (credentials, callback) => passwordBroker().reset(credentials, callback),
  createToken: (user) => passwordBroker().createToken(user),
  tokenExists: (user, token) => passwordBroker().tokenExists(user, token),
  deleteToken: (user) => passwordBroker().deleteToken(user),
  message: (status) => statusMessage(status),
}

import { pathToFileURL } from 'node:url'
import { type Application, parseDuration } from '@amphion/core'
import { HashManager } from '@amphion/hash'
import type { HttpContext } from '@amphion/http'
import type {
  AuthConfig,
  GuardConfig,
  JwtGuardConfig,
  OrmProviderConfig,
  ProviderConfig,
  SessionGuardConfig,
  TokenGuardConfig,
} from './config.ts'
import type { AuthUser, Credentials, Guard, UserProvider } from './contracts.ts'
import { InvalidAuthConfigException } from './errors.ts'
import type { AuthEventName, AuthEvents, AuthListener } from './events.ts'
import { JwtGuard } from './guards/jwt-guard.ts'
import { SessionGuard } from './guards/session-guard.ts'
import { TokenGuard } from './guards/token-guard.ts'
import { OrmUserProvider } from './providers/orm-user-provider.ts'

/** Builds a guard of a custom driver for one request. */
export type GuardFactory = (
  name: string,
  config: GuardConfig,
  ctx: HttpContext,
  manager: AuthManager,
) => Guard<AuthUser>

/** Builds a user provider of a custom driver. */
export type UserProviderFactory = (
  config: ProviderConfig,
  app: Application,
) => UserProvider<AuthUser>

/** `config/auth.ts` with the defaults filled in. */
export interface ResolvedAuthConfig {
  defaultGuard: string
  defaultPasswords: string
  passwords: Record<string, { provider: string; table: string; expire: number; throttle: number }>
  passwordTimeout: number
  verificationExpire: number
  twoFactor: { issuer: string | undefined }
  passkeys: { rpName: string | undefined; rpId: string | undefined; origin: readonly string[] }
  guards: Record<string, GuardConfig>
  providers: Record<string, ProviderConfig>
  rehashOnLogin: boolean
}

/** Fills in the defaults of `config/auth.ts`: a `web` session guard and an `api` token guard. */
export function resolveAuthConfig(config: AuthConfig = {}): ResolvedAuthConfig {
  return {
    defaultGuard: config.defaults?.guard ?? 'web',
    guards: config.guards ?? {
      web: { driver: 'session', provider: 'users' },
      api: { driver: 'token', provider: 'users' },
    },
    providers: config.providers ?? {},
    rehashOnLogin: config.rehashOnLogin ?? true,
    defaultPasswords: config.defaults?.passwords ?? 'users',
    passwords: Object.fromEntries(
      Object.entries(config.passwords ?? { users: {} }).map(([name, broker]) => [
        name,
        {
          provider: broker.provider ?? 'users',
          table: broker.table ?? 'password_reset_tokens',
          expire: parseDuration(broker.expire ?? '60m'),
          throttle: parseDuration(broker.throttle ?? '60s'),
        },
      ]),
    ),
    passwordTimeout: parseDuration(config.passwordTimeout ?? '3h'),
    verificationExpire: parseDuration(config.verificationExpire ?? '60m'),
    twoFactor: { issuer: config.twoFactor?.issuer },
    passkeys: {
      rpName: config.passkeys?.rpName,
      rpId: config.passkeys?.rpId,
      origin:
        config.passkeys?.origin === undefined
          ? []
          : typeof config.passkeys.origin === 'string'
            ? [config.passkeys.origin]
            : [...config.passkeys.origin],
    },
  }
}

/**
 * The app's authentication setup, like Laravel's `AuthManager`: the guard and provider drivers,
 * the user providers, and the auth events. Guards hold the user of one request, so they are
 * built per request by `ctx.auth` (an {@link Authenticator}), never kept here.
 */
export class AuthManager {
  readonly config: ResolvedAuthConfig
  readonly #app: Application
  readonly #guardDrivers = new Map<string, GuardFactory>()
  readonly #providerDrivers = new Map<string, UserProviderFactory>()
  readonly #providers = new Map<string, UserProvider<AuthUser>>()
  readonly #listeners = new Map<AuthEventName, AuthListener<never>[]>()
  #dummyHash: Promise<string> | undefined

  constructor(app: Application, config: AuthConfig = {}) {
    this.#app = app
    this.config = resolveAuthConfig(config)
  }

  /** The default guard's name. */
  getDefaultDriver(): string {
    return this.config.defaultGuard
  }

  /** Adds a guard driver, like Laravel's `Auth::extend()`. */
  extend(driver: string, factory: GuardFactory): this {
    this.#guardDrivers.set(driver, factory)
    return this
  }

  /** Adds a user provider driver, like Laravel's `Auth::provider()`. */
  provider(driver: string, factory: UserProviderFactory): this {
    this.#providerDrivers.set(driver, factory)
    this.#providers.clear()
    return this
  }

  /** The user provider with this name in config/auth.ts. Providers are shared. */
  createUserProvider(name: string): UserProvider<AuthUser> {
    let provider = this.#providers.get(name)
    if (provider !== undefined) return provider
    const config = this.config.providers[name] ?? this.#defaultProvider(name)
    if (config === undefined) {
      throw new InvalidAuthConfigException(`There is no user provider named "${name}".`)
    }
    const custom = this.#providerDrivers.get(config.driver)
    if (custom !== undefined) {
      provider = custom(config, this.#app)
    } else if (config.driver === 'orm') {
      const { model } = config as OrmProviderConfig
      if (model === undefined) {
        throw new InvalidAuthConfigException(`The user provider "${name}" needs a model.`, {
          help: "Set providers.users.model in config/auth.ts: () => import('#app/Models/User.ts').",
        })
      }
      provider = new OrmUserProvider(
        model,
        this.#app.make(HashManager),
      ) as unknown as UserProvider<AuthUser>
    } else {
      throw new InvalidAuthConfigException(
        `The user provider "${name}" uses the unknown driver "${config.driver}".`,
      )
    }
    this.#providers.set(name, provider)
    return provider
  }

  /** Laravel's default: the `users` provider is the app's `app/Models/User.ts`. */
  #defaultProvider(name: string): ProviderConfig | undefined {
    if (name !== 'users') return undefined
    const file = pathToFileURL(this.#app.makePath('app/Models/User.ts')).href
    return { driver: 'orm', model: () => import(file) }
  }

  /** Builds the guard with this name for a request. */
  createGuard(name: string, ctx: HttpContext): Guard<AuthUser> {
    const config = this.config.guards[name]
    if (config === undefined) {
      throw new InvalidAuthConfigException(`There is no auth guard named "${name}".`)
    }
    const custom = this.#guardDrivers.get(config.driver)
    if (custom !== undefined) return custom(name, config, ctx, this)
    const providerName = config.provider
    if (typeof providerName !== 'string') {
      throw new InvalidAuthConfigException(`The auth guard "${name}" needs a provider.`)
    }
    const provider = this.createUserProvider(providerName)
    switch (config.driver) {
      case 'session': {
        const { rememberDuration } = config as SessionGuardConfig
        return new SessionGuard(name, ctx, provider, this, rememberDuration)
      }
      case 'token':
        return new TokenGuard(name, ctx, provider, this, (config as TokenGuardConfig).expiration)
      case 'jwt':
        return new JwtGuard(name, ctx, provider, this, config as JwtGuardConfig)
      default:
        throw new InvalidAuthConfigException(
          `The auth guard "${name}" uses the unknown driver "${config.driver}".`,
        )
    }
  }

  /** The names of the guards with the `session` driver. */
  sessionGuards(): string[] {
    return Object.entries(this.config.guards)
      .filter(([, config]) => config.driver === 'session')
      .map(([name]) => name)
  }

  // Events -----------------------------------------------------------------------------------

  /** Listens to an auth event. Returns a function that stops listening. */
  on<E extends AuthEventName>(event: E, listener: AuthListener<E>): () => void {
    const list = this.#listeners.get(event) ?? []
    list.push(listener as AuthListener<never>)
    this.#listeners.set(event, list)
    return () => {
      const current = this.#listeners.get(event) ?? []
      this.#listeners.set(
        event,
        current.filter((entry) => entry !== listener),
      )
    }
  }

  /** Fires an auth event; listeners run in order and are awaited. */
  async emit<E extends AuthEventName>(event: E, payload: AuthEvents[E]): Promise<void> {
    for (const listener of this.#listeners.get(event) ?? []) {
      await (listener as AuthListener<E>)(payload)
    }
  }

  // Timing -----------------------------------------------------------------------------------

  /**
   * Checks the password against a throwaway hash, so a login for an email that does not exist
   * takes as long as one with a wrong password.
   */
  async dummyCheck(credentials: Credentials): Promise<void> {
    const password = typeof credentials.password === 'string' ? credentials.password : ''
    const hasher = this.#app.make(HashManager)
    this.#dummyHash ??= hasher.make('amphion-timing-dummy')
    await hasher.check(password, await this.#dummyHash)
  }
}

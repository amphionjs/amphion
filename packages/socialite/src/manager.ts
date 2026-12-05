import { Application, RequestContext } from '@amphion/core'
import { HttpContext } from '@amphion/http'
import * as client from 'openid-client'
import type { ServicesConfig, SocialiteProviderConfig } from './config.ts'
import { InvalidSocialiteConfigException } from './errors.ts'
import {
  allowLoopback,
  GitHubProvider,
  isLoopback,
  OpenIdProvider,
  type SocialiteProvider,
} from './providers.ts'

/** Builds a provider of a custom driver for one request. */
export type ProviderFactory = (
  name: string,
  config: SocialiteProviderConfig,
  ctx: HttpContext,
  manager: SocialiteManager,
) => SocialiteProvider

const ISSUERS: Record<string, string> = {
  google: 'https://accounts.google.com',
}

/**
 * The login providers, like Laravel Socialite's manager. Providers are built per request
 * (`Socialite.driver('github')`); the providers' server metadata is fetched once and cached.
 */
export class SocialiteManager {
  readonly #services: ServicesConfig
  readonly #configurations = new Map<string, Promise<client.Configuration>>()
  readonly #drivers = new Map<string, ProviderFactory>()

  constructor(services: ServicesConfig = {}) {
    this.#services = services
  }

  /** Adds a driver, like Socialite's `extend()`. */
  extend(driver: string, factory: ProviderFactory): this {
    this.#drivers.set(driver, factory)
    return this
  }

  /** The provider with this name, for the current request (or `ctx`). */
  driver(name: string, ctx: HttpContext = currentContext()): SocialiteProvider {
    const config = this.#services[name] as SocialiteProviderConfig | undefined
    if (config === undefined || typeof config !== 'object') {
      throw new InvalidSocialiteConfigException(
        `There is no "${name}" provider in config/services.ts.`,
      )
    }
    const driver = config.driver ?? name
    const custom = this.#drivers.get(driver)
    if (custom !== undefined) return custom(name, config, ctx, this)
    const configuration = () => this.configuration(name, config)
    if (driver === 'github') return new GitHubProvider(name, config, ctx, configuration)
    if (driver === 'oidc' || Object.hasOwn(ISSUERS, driver)) {
      return new OpenIdProvider(name, config, ctx, configuration)
    }
    throw new InvalidSocialiteConfigException(
      `The "${name}" provider uses the unknown driver "${driver}".`,
    )
  }

  /** The provider's server metadata and client: discovered for OpenID Connect, fixed for GitHub. */
  configuration(name: string, config: SocialiteProviderConfig): Promise<client.Configuration> {
    let pending = this.#configurations.get(name)
    if (pending === undefined) {
      pending = this.#configure(config.driver ?? name, config)
      pending.catch(() => this.#configurations.delete(name))
      this.#configurations.set(name, pending)
    }
    return pending
  }

  async #configure(driver: string, config: SocialiteProviderConfig): Promise<client.Configuration> {
    const clientId = String(config.clientId)
    const secret = String(config.clientSecret)
    if (driver === 'github') return this.#github(config, clientId, secret)
    const issuer = config.issuer ?? (Object.hasOwn(ISSUERS, driver) ? ISSUERS[driver] : undefined)
    if (issuer === undefined) {
      throw new InvalidSocialiteConfigException(`The "${driver}" provider needs an issuer.`)
    }
    const url = new URL(issuer)
    // openid-client looks for allowInsecureRequests itself in `execute` to allow an http
    // discovery request, so it is passed as is, for a provider on this machine only.
    const insecure = url.protocol === 'http:' && isLoopback(url)
    return client.discovery(
      url,
      clientId,
      secret,
      undefined,
      insecure ? { execute: [client.allowInsecureRequests] } : undefined,
    )
  }

  #github(config: SocialiteProviderConfig, clientId: string, secret: string): client.Configuration {
    const authorize = new URL(config.authorizeUrl ?? 'https://github.com/login/oauth/authorize')
    const token = new URL(config.tokenUrl ?? 'https://github.com/login/oauth/access_token')
    const configuration = new client.Configuration(
      {
        issuer: authorize.origin,
        authorization_endpoint: authorize.href,
        token_endpoint: token.href,
      },
      clientId,
      secret,
    )
    allowLoopback(configuration, token)
    return configuration
  }
}

function currentContext(): HttpContext {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
  if (ctx === undefined) {
    throw new InvalidSocialiteConfigException('Socialite works only while a request is handled.')
  }
  return ctx
}

/** The app's Socialite manager. */
export function socialiteManager(): SocialiteManager {
  const app = Application.getInstance()
  if (!app?.bound(SocialiteManager)) {
    throw new InvalidSocialiteConfigException('Socialite is not set up.', {
      help: 'Add SocialiteServiceProvider from @amphion/socialite to bootstrap/providers.ts.',
    })
  }
  return app.make(SocialiteManager)
}

/**
 * Logging in with another site, like Laravel's `Socialite` facade:
 *
 * ```ts
 * Route.get('/auth/github/redirect', () => Socialite.driver('github').redirect())
 * Route.get('/auth/github/callback', async () => {
 *   const githubUser = await Socialite.driver('github').user()
 *   // find or create the local user, then log them in
 * })
 * ```
 */
export const Socialite: SocialiteManager = new Proxy({} as SocialiteManager, {
  get(_target, property) {
    const manager = socialiteManager()
    const value = Reflect.get(manager, property, manager) as unknown
    return typeof value === 'function' ? value.bind(manager) : value
  },
})

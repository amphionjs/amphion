import { timingSafeEqual } from 'node:crypto'
import type { HttpContext, Response } from '@amphion/http'
import { UrlGenerator } from '@amphion/http'
import { requireSession } from '@amphion/session'
import * as client from 'openid-client'
import type { SocialiteProviderConfig } from './config.ts'
import {
  InvalidSocialiteConfigException,
  InvalidStateException,
  SocialiteException,
} from './errors.ts'
import { SocialiteUser, stringField } from './user.ts'

/** How long a login may take between the redirect and the callback. */
const STATE_LIFETIME = 10 * 60 * 1000

interface StoredState {
  state: string
  verifier: string
  nonce: string | undefined
  at: number
}

/** The token response of the code exchange. */
export type TokenResponse = Awaited<ReturnType<typeof client.authorizationCodeGrant>>

/** Hosts where plain http is allowed: a provider on this machine (local development, tests). */
export function isLoopback(url: URL): boolean {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname)
}

/** Lets openid-client use plain http, for a loopback provider only. */
export function allowLoopback(config: client.Configuration, url: URL): void {
  if (url.protocol === 'http:' && isLoopback(url)) client.allowInsecureRequests(config)
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * A login provider for one request, like Laravel Socialite's providers. Every login uses the
 * authorization code flow with PKCE; the `state` (and the OpenID Connect `nonce`) live in the
 * session and work once.
 *
 * ```ts
 * return Socialite.driver('github').redirect()
 * const githubUser = await Socialite.driver('github').user()
 * ```
 */
export abstract class SocialiteProvider {
  readonly name: string
  readonly config: SocialiteProviderConfig
  readonly ctx: HttpContext
  #scopes: string[]
  #parameters: Record<string, string> = {}
  readonly #configuration: () => Promise<client.Configuration>

  constructor(
    name: string,
    config: SocialiteProviderConfig,
    ctx: HttpContext,
    configuration: () => Promise<client.Configuration>,
  ) {
    if (!config.clientId || !config.clientSecret || !config.redirect) {
      throw new InvalidSocialiteConfigException(
        `The "${name}" provider needs clientId, clientSecret and redirect in config/services.ts.`,
      )
    }
    this.name = name
    this.config = config
    this.ctx = ctx
    this.#configuration = configuration
    this.#scopes = [...(config.scopes ?? this.defaultScopes())]
  }

  /** The scopes asked for when the config sets none. */
  protected abstract defaultScopes(): string[]

  /** True for OpenID Connect providers, which return an ID token bound to a nonce. */
  protected abstract usesOpenId(): boolean

  /** Builds the user from the token response. */
  protected abstract mapUser(
    configuration: client.Configuration,
    tokens: TokenResponse,
  ): Promise<SocialiteUser>

  /** Adds scopes: `.scopes(['repo'])`. */
  scopes(scopes: readonly string[]): this {
    this.#scopes = [...new Set([...this.#scopes, ...scopes])]
    return this
  }

  /** Replaces the scopes. */
  setScopes(scopes: readonly string[]): this {
    this.#scopes = [...scopes]
    return this
  }

  /** Adds parameters to the authorization URL: `.with({ prompt: 'consent' })`. */
  with(parameters: Record<string, string>): this {
    this.#parameters = { ...this.#parameters, ...parameters }
    return this
  }

  /** The absolute callback URL. */
  redirectUrl(): string {
    const redirect = this.config.redirect
    if (/^https?:\/\//i.test(redirect)) return redirect
    return this.ctx.container.make(UrlGenerator).to(redirect)
  }

  get #stateKey(): string {
    return `socialite.${this.name}`
  }

  /** Sends the user to the provider to log in. */
  async redirect(): Promise<Response> {
    const configuration = await this.#configuration()
    const verifier = client.randomPKCECodeVerifier()
    const state = client.randomState()
    const nonce = this.usesOpenId() ? client.randomNonce() : undefined
    requireSession(this.ctx).put(this.#stateKey, {
      state,
      verifier,
      nonce,
      at: Date.now(),
    } satisfies StoredState)
    const parameters: Record<string, string> = {
      ...this.#parameters,
      redirect_uri: this.redirectUrl(),
      scope: this.#scopes.join(' '),
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state,
    }
    if (nonce !== undefined) parameters.nonce = nonce
    const url = client.buildAuthorizationUrl(configuration, parameters)
    return this.ctx.response.redirect().away(url.href)
  }

  /**
   * The user, on the callback route: checks the `state`, exchanges the code (with the PKCE
   * verifier) and reads the user. Throws `E_SOCIALITE_INVALID_STATE` for a forged, replayed or
   * expired callback, and `E_SOCIALITE_FAILED` when the provider refused.
   */
  async user(): Promise<SocialiteUser> {
    const stored = requireSession(this.ctx).pull<StoredState | undefined>(this.#stateKey)
    const current = new URL(this.ctx.request.fullUrl())
    const given = current.searchParams.get('state') ?? ''
    if (
      stored === undefined ||
      typeof stored.state !== 'string' ||
      Date.now() - stored.at > STATE_LIFETIME ||
      !sameString(given, stored.state)
    ) {
      throw new InvalidStateException('Invalid state.')
    }
    const configuration = await this.#configuration()
    let tokens: TokenResponse
    try {
      tokens = await client.authorizationCodeGrant(
        configuration,
        current,
        {
          pkceCodeVerifier: stored.verifier,
          expectedState: stored.state,
          ...(stored.nonce === undefined ? {} : { expectedNonce: stored.nonce }),
          idTokenExpected: this.usesOpenId(),
        },
        { redirect_uri: this.redirectUrl() },
      )
    } catch (error) {
      const reason = (error as { error?: unknown }).error
      throw new SocialiteException(
        typeof reason === 'string'
          ? `The ${this.name} login failed: ${reason}.`
          : `The ${this.name} login could not be verified.`,
        { cause: error },
      )
    }
    return this.mapUser(configuration, tokens)
  }

  /** The user from a token response, with the token fields filled in. */
  protected userFrom(
    tokens: TokenResponse,
    fields: Omit<ConstructorParameters<typeof SocialiteUser>[0], 'token'>,
  ): SocialiteUser {
    const scope = typeof tokens.scope === 'string' ? tokens.scope : ''
    return new SocialiteUser({
      ...fields,
      token: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresIn: tokens.expires_in,
      approvedScopes: scope === '' ? [] : scope.split(/[ ,]+/),
    })
  }
}

/** Any OpenID Connect provider, found through its issuer's discovery document. */
export class OpenIdProvider extends SocialiteProvider {
  protected defaultScopes(): string[] {
    return ['openid', 'profile', 'email']
  }

  protected usesOpenId(): boolean {
    return true
  }

  protected async mapUser(
    configuration: client.Configuration,
    tokens: TokenResponse,
  ): Promise<SocialiteUser> {
    const claims = (tokens.claims() ?? {}) as Record<string, unknown>
    const subject = stringField(claims, 'sub')
    if (subject === undefined) throw new SocialiteException('The ID token has no subject.')
    let info: Record<string, unknown> = {}
    if (configuration.serverMetadata().userinfo_endpoint !== undefined) {
      info = (await client.fetchUserInfo(configuration, tokens.access_token, subject)) as Record<
        string,
        unknown
      >
    }
    const raw = { ...info, ...claims }
    return this.userFrom(tokens, {
      id: subject,
      nickname: stringField(raw, 'preferred_username') ?? stringField(raw, 'nickname'),
      name: stringField(raw, 'name'),
      email: stringField(raw, 'email'),
      emailVerified: raw.email_verified === true,
      avatar: stringField(raw, 'picture'),
      raw,
    })
  }
}

/** GitHub (OAuth 2.0; its API gives the user and the primary verified email). */
export class GitHubProvider extends SocialiteProvider {
  protected defaultScopes(): string[] {
    return ['read:user', 'user:email']
  }

  protected usesOpenId(): boolean {
    return false
  }

  /** The API root: `https://api.github.com`, or GitHub Enterprise's. */
  apiUrl(): string {
    return (this.config.apiUrl ?? 'https://api.github.com').replace(/\/+$/, '')
  }

  async #get(configuration: client.Configuration, token: string, path: string): Promise<unknown> {
    const response = await client.fetchProtectedResource(
      configuration,
      token,
      new URL(`${this.apiUrl()}${path}`),
      'GET',
      undefined,
      new Headers({ accept: 'application/vnd.github+json' }),
    )
    if (!response.ok)
      throw new SocialiteException(`GitHub answered ${response.status} for ${path}.`)
    return response.json()
  }

  protected async mapUser(
    configuration: client.Configuration,
    tokens: TokenResponse,
  ): Promise<SocialiteUser> {
    const raw = (await this.#get(configuration, tokens.access_token, '/user')) as Record<
      string,
      unknown
    >
    if (raw.id === undefined || raw.id === null) {
      throw new SocialiteException('GitHub returned no user id.')
    }
    // The profile email may be hidden or unverified; the emails API knows the primary one.
    let email: string | undefined
    let verified = false
    try {
      const emails = (await this.#get(configuration, tokens.access_token, '/user/emails')) as {
        email?: unknown
        primary?: unknown
        verified?: unknown
      }[]
      const primary = Array.isArray(emails)
        ? emails.find((entry) => entry.primary === true && entry.verified === true)
        : undefined
      if (typeof primary?.email === 'string') {
        email = primary.email
        verified = true
      }
    } catch {
      // Without the user:email scope, fall back to the public profile email (unverified).
    }
    return this.userFrom(tokens, {
      id: String(raw.id),
      nickname: stringField(raw, 'login'),
      name: stringField(raw, 'name'),
      email: email ?? stringField(raw, 'email'),
      emailVerified: verified,
      avatar: stringField(raw, 'avatar_url'),
      raw,
    })
  }
}

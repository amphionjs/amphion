/** A provider in `config/services.ts`, like Laravel's `services.github`. */
export interface SocialiteProviderConfig {
  /** The driver: `github`, `google` or `oidc`. Default: the provider's name. */
  driver?: 'github' | 'google' | 'oidc' | (string & {})
  clientId: string | undefined
  clientSecret: string | undefined
  /** Where the provider sends the user back: a path (`/auth/github/callback`) or a URL. */
  redirect: string
  /** The scopes to ask for. Default: the driver's (`openid profile email`, or GitHub's). */
  scopes?: readonly string[]
  /** `oidc`: the issuer, whose `/.well-known/openid-configuration` is read. */
  issuer?: string
  /** `github`: other endpoints, for GitHub Enterprise. */
  authorizeUrl?: string
  tokenUrl?: string
  apiUrl?: string
}

/** `config/services.ts`: third-party services, such as login providers. */
export type ServicesConfig = Record<string, SocialiteProviderConfig | Record<string, unknown>>

/**
 * Types `config/services.ts`:
 *
 * ```ts
 * import { defineServicesConfig } from '@amphion/socialite'
 * import env from '#bootstrap/env.ts'
 *
 * export default defineServicesConfig({
 *   github: {
 *     clientId: env.get('GITHUB_CLIENT_ID'),
 *     clientSecret: env.get('GITHUB_CLIENT_SECRET'),
 *     redirect: '/auth/github/callback',
 *   },
 * })
 * ```
 */
export function defineServicesConfig<const T extends ServicesConfig>(config: T): T {
  return config
}

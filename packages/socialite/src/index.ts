/**
 * @amphion/socialite: logging in with GitHub, Google or any OpenID Connect provider, like
 * Laravel Socialite. The authorization code flow with PKCE, through openid-client.
 */

export {
  defineServicesConfig,
  type ServicesConfig,
  type SocialiteProviderConfig,
} from './config.ts'
export {
  InvalidSocialiteConfigException,
  InvalidStateException,
  SocialiteException,
} from './errors.ts'
export { type ProviderFactory, Socialite, SocialiteManager, socialiteManager } from './manager.ts'
export { SocialiteServiceProvider } from './provider.ts'
export {
  GitHubProvider,
  isLoopback,
  OpenIdProvider,
  SocialiteProvider,
  type TokenResponse,
} from './providers.ts'
export { SocialiteUser } from './user.ts'

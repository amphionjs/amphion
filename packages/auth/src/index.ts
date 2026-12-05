/**
 * @amphion/auth: authentication, like Laravel's. Session, API token (Sanctum-style) and JWT
 * guards, the `Authenticatable` user model, "remember me", and the `auth`, `guest` and ability
 * middleware.
 */

// Adds ctx.auth and middleware.redirectGuestsTo() / redirectUsersTo().
export { type AuthRedirects, authRedirects, type RedirectTarget } from './augment.ts'
export { Authenticator } from './authenticator.ts'
export {
  type AuthConfig,
  type CustomGuardConfig,
  type CustomProviderConfig,
  defineAuthConfig,
  type GuardConfig,
  type JwtGuardConfig,
  type ModelReference,
  type OrmProviderConfig,
  type PasswordBrokerConfig,
  type ProviderConfig,
  type SessionGuardConfig,
  type TokenGuardConfig,
} from './config.ts'
export type {
  AuthenticatableContract,
  AuthenticatesAs,
  AuthUser,
  Credentials,
  Guard,
  StatefulGuard,
  UserProvider,
} from './contracts.ts'
export {
  AuthenticationException,
  AuthNotAvailableException,
  EmailNotVerifiedException,
  InvalidAuthConfigException,
  JwtNotInstalledException,
  MissingAbilityException,
  PasswordConfirmationRequiredException,
  UnsupportedGuardMethodException,
} from './errors.ts'
export {
  type AuthEventName,
  type AuthEvents,
  type AuthListener,
  withoutPasswords,
} from './events.ts'
export { Auth, type AuthFacade, auth, authManager } from './facade.ts'
export { JwtGuard } from './guards/jwt-guard.ts'
export { SessionGuard } from './guards/session-guard.ts'
export { TokenGuard } from './guards/token-guard.ts'
export {
  AuthManager,
  type GuardFactory,
  type ResolvedAuthConfig,
  resolveAuthConfig,
  type UserProviderFactory,
} from './manager.ts'
export {
  Authenticate,
  CheckAbilities,
  CheckForAnyAbility,
  EnsureEmailIsVerified,
  PASSWORD_CONFIRMED_AT,
  RedirectIfAuthenticated,
  RequirePassword,
} from './middleware.ts'
export { Authenticatable, emailVerificationHash } from './models/authenticatable.ts'
export { Passkey } from './models/passkey.ts'
export {
  hashToken,
  type NewAccessToken,
  PersonalAccessToken,
} from './models/personal-access-token.ts'
export { deliverLink, LinkDeliveryException } from './notifications.ts'
export {
  loginWithPasskey,
  PasskeyException,
  PasskeysNotInstalledException,
  passkeyAuthenticationOptions,
  passkeyRegistrationOptions,
  type RelyingParty,
  registerPasskey,
  relyingParty,
  verifyPasskey,
} from './passkeys.ts'
export {
  type CanResetPassword,
  Password,
  PasswordBroker,
  PasswordStatus,
  type PasswordStatusValue,
  passwordBroker,
  type ResetCredentials,
} from './passwords.ts'
export { AuthServiceProvider } from './provider.ts'
export { OrmUserProvider } from './providers/orm-user-provider.ts'
export {
  completeTwoFactorChallenge,
  startTwoFactorChallenge,
  type TwoFactorUser,
  twoFactorChallengedUser,
} from './two-factor.ts'
export { verifyEmail } from './verification.ts'

import { Exception } from '@amphion/core'

// The errors @amphion/auth throws. Messages never contain a password, a token or a hash.

/**
 * The request needs a logged-in user (401), like Laravel's `AuthenticationException`. JSON
 * clients get `{ "message": "Unauthenticated." }`; browsers are sent to the login page.
 */
export class AuthenticationException extends Exception {
  static override status = 401
  static override code: string | undefined = 'E_UNAUTHENTICATED'

  /** The guards that were tried. */
  readonly guards: readonly string[]
  /** Where to send a browser, usually the login page. */
  readonly redirectTo: string | undefined

  constructor(message = 'Unauthenticated.', guards: readonly string[] = [], redirectTo?: string) {
    super(message)
    this.guards = guards
    this.redirectTo = redirectTo
  }
}

/**
 * The route needs a verified email (403 "Your email address is not verified."), like Laravel's
 * `EnsureEmailIsVerified`. Browsers are sent to the `verification.notice` page.
 */
export class EmailNotVerifiedException extends Exception {
  static override status = 403
  static override code: string | undefined = 'E_EMAIL_NOT_VERIFIED'

  /** Where to send a browser. */
  readonly redirectTo: string | undefined

  constructor(redirectTo?: string, message = 'Your email address is not verified.') {
    super(message)
    this.redirectTo = redirectTo
  }
}

/**
 * The route needs the password confirmed recently (423 "Password confirmation required."), like
 * Laravel's `RequirePassword`. Browsers are sent to the `password.confirm` page.
 */
export class PasswordConfirmationRequiredException extends Exception {
  static override status = 423
  static override code: string | undefined = 'E_PASSWORD_CONFIRMATION_REQUIRED'

  /** Where to send a browser. */
  readonly redirectTo: string | undefined

  constructor(redirectTo?: string, message = 'Password confirmation required.') {
    super(message)
    this.redirectTo = redirectTo
  }
}

/** The API token lacks an ability the route needs (403), like Sanctum's `MissingAbilityException`. */
export class MissingAbilityException extends Exception {
  static override status = 403
  static override code: string | undefined = 'E_MISSING_ABILITY'

  /** The abilities that were required. */
  readonly abilities: readonly string[]

  constructor(abilities: readonly string[] = [], message = 'Invalid ability provided.') {
    super(message)
    this.abilities = abilities
  }
}

/** `config/auth.ts` is missing something a guard or provider needs. */
export class InvalidAuthConfigException extends Exception {
  static override code: string | undefined = 'E_INVALID_AUTH_CONFIG'
  static override help: string | undefined = 'Check the guards and providers in config/auth.ts.'
}

/** A guard was asked for something its driver cannot do, such as `attempt()` on the token guard. */
export class UnsupportedGuardMethodException extends Exception {
  static override code: string | undefined = 'E_UNSUPPORTED_GUARD_METHOD'
}

/** `Auth` or `ctx.auth` was used outside a request, or without `AuthServiceProvider`. */
export class AuthNotAvailableException extends Exception {
  static override code: string | undefined = 'E_AUTH_NOT_AVAILABLE'
  static override help: string | undefined =
    'Add AuthServiceProvider from @amphion/auth to bootstrap/providers.ts, and use Auth inside a request.'
}

/** The `jwt` guard needs the optional `jose` package. */
export class JwtNotInstalledException extends Exception {
  static override code: string | undefined = 'E_JWT_NOT_INSTALLED'
  static override help: string | undefined = 'Install it: npm install jose'
}

import type { CommandEntry } from '@amphion/cli'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import { ExceptionHandler, httpSetup, USER_RESOLVER_KEY } from '@amphion/http'
import { SessionManager, sessionOf } from '@amphion/session'
import type { AuthConfig } from './config.ts'
import {
  AuthenticationException,
  EmailNotVerifiedException,
  PasswordConfirmationRequiredException,
} from './errors.ts'
import { AuthManager } from './manager.ts'
import {
  Authenticate,
  CheckAbilities,
  CheckForAnyAbility,
  EnsureEmailIsVerified,
  RedirectIfAuthenticated,
  RequirePassword,
} from './middleware.ts'

/**
 * Registers authentication: the {@link AuthManager} from `config/auth.ts`, `ctx.auth`, the
 * `auth`, `guest`, `abilities` and `ability` middleware, the redirect of guests to the login
 * page, and the `install:api` command. It also tells the session's `database` driver who is
 * logged in (the `user_id` column).
 */
export class AuthServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [() => import('./commands/install-api.ts')]

  register(): void {
    const app = this.app
    app.singleton(
      AuthManager,
      () => new AuthManager(app, app.config.get('auth' as ConfigPath) as AuthConfig),
    )
    // `throttle:60,1` counts per user: the request's default guard, resolved on demand.
    app.instance(USER_RESOLVER_KEY, async (ctx) => (await ctx.auth.user())?.getAuthIdentifier())
    const setup = httpSetup(app)
    setup.middleware.alias({
      auth: Authenticate,
      guest: RedirectIfAuthenticated,
      abilities: CheckAbilities,
      ability: CheckForAnyAbility,
      verified: EnsureEmailIsVerified,
      'password.confirm': RequirePassword,
    })
    // Browsers go to the login, verification or confirmation page (and come back after it);
    // JSON clients get the default error (401, 403 or 423).
    setup.exceptions.push((exceptions) => {
      for (const type of [
        AuthenticationException,
        EmailNotVerifiedException,
        PasswordConfirmationRequiredException,
      ]) {
        exceptions.render(type, (error, ctx) => {
          if (error.redirectTo === undefined) return undefined
          if (ctx.container.make(ExceptionHandler).shouldRenderJson(ctx, error)) return undefined
          return ctx.response.redirect().guest(error.redirectTo)
        })
      }
    })
  }

  boot(): void {
    const app = this.app
    if (!app.bound(SessionManager)) return
    const manager = app.make(AuthManager)
    app.make(SessionManager).resolveUserIdUsing((ctx) => {
      const session = sessionOf(ctx)
      for (const guard of manager.sessionGuards()) {
        const id = session?.get<unknown>(`login_${guard}`)
        if (id !== undefined && id !== null) return id
      }
      return null
    })
  }
}

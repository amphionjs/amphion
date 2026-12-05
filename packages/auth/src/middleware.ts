import { Application } from '@amphion/core'
import { type HttpContext, httpSetup, type NextFn, Router, UrlGenerator } from '@amphion/http'
import { authRedirects, type RedirectTarget } from './augment.ts'
import {
  AuthenticationException,
  EmailNotVerifiedException,
  MissingAbilityException,
  PasswordConfirmationRequiredException,
} from './errors.ts'
import { AuthManager } from './manager.ts'
import { Authenticatable } from './models/authenticatable.ts'

function target(ctx: HttpContext, configured: RedirectTarget | undefined): string | undefined {
  if (configured === undefined) return undefined
  return typeof configured === 'function' ? configured(ctx) : configured
}

function routeUrl(ctx: HttpContext, ...names: string[]): string | undefined {
  const router = ctx.container.make(Router)
  const name = names.find((candidate) => router.has(candidate))
  return name === undefined ? undefined : ctx.container.make(UrlGenerator).route(name as never)
}

function settings(ctx: HttpContext) {
  const container = ctx.container
  return container instanceof Application ? authRedirects(httpSetup(container).middleware) : {}
}

/**
 * Lets only authenticated users through, like Laravel's `Authenticate`. Use it by its alias:
 * `auth` (the default guard) or `auth:api` / `auth:web,api` (the first guard with a user wins
 * and becomes the request's default).
 *
 * Guests get `E_UNAUTHENTICATED`: 401 for JSON clients, otherwise a redirect to the login page
 * (`redirectGuestsTo()`, or the `login` route), which remembers the page for `intended()`.
 */
export class Authenticate {
  async handle(ctx: HttpContext, next: NextFn, ...guards: string[]): Promise<void> {
    const names = guards.length > 0 ? guards : [ctx.auth.getDefaultDriver()]
    for (const name of names) {
      if (await ctx.auth.guard(name).check()) {
        ctx.auth.shouldUse(name)
        await next()
        return
      }
    }
    const redirectTo = target(ctx, settings(ctx).guests) ?? routeUrl(ctx, 'login')
    throw new AuthenticationException('Unauthenticated.', names, redirectTo)
  }
}

/**
 * Keeps logged-in users away from guest pages such as the login form, like Laravel's
 * `RedirectIfAuthenticated`. Use it by its alias: `guest` or `guest:web`.
 */
export class RedirectIfAuthenticated {
  async handle(ctx: HttpContext, next: NextFn, ...guards: string[]): Promise<void> {
    const names = guards.length > 0 ? guards : [ctx.auth.getDefaultDriver()]
    for (const name of names) {
      if (await ctx.auth.guard(name).check()) {
        const destination =
          target(ctx, settings(ctx).users) ?? routeUrl(ctx, 'dashboard', 'home') ?? '/'
        ctx.response.redirect().to(destination)
        return
      }
    }
    await next()
  }
}

async function tokenUser(ctx: HttpContext): Promise<Authenticatable> {
  const user = await ctx.auth.user()
  if (user === undefined) throw new AuthenticationException('Unauthenticated.')
  if (!(user instanceof Authenticatable)) {
    throw new MissingAbilityException(
      [],
      'Token abilities need a user model that extends Authenticatable.',
    )
  }
  return user
}

/**
 * Needs every ability on the request's API token, like Sanctum's `CheckAbilities`:
 * `.middleware(['auth:api', 'abilities:posts:write,posts:delete'])`.
 */
export class CheckAbilities {
  async handle(ctx: HttpContext, next: NextFn, ...abilities: string[]): Promise<void> {
    const user = await tokenUser(ctx)
    const missing = abilities.filter((ability) => !user.tokenCan(ability))
    if (missing.length > 0) throw new MissingAbilityException(missing)
    await next()
  }
}

/**
 * Needs at least one of the abilities on the request's API token, like Sanctum's
 * `CheckForAnyAbility`: `.middleware(['auth:api', 'ability:posts:write,admin'])`.
 */
export class CheckForAnyAbility {
  async handle(ctx: HttpContext, next: NextFn, ...abilities: string[]): Promise<void> {
    const user = await tokenUser(ctx)
    if (!abilities.some((ability) => user.tokenCan(ability))) {
      throw new MissingAbilityException(abilities)
    }
    await next()
  }
}

/**
 * Needs a verified email, like Laravel's `EnsureEmailIsVerified`: `.middleware(['auth',
 * 'verified'])`. Users whose `email_verified_at` is empty get `E_EMAIL_NOT_VERIFIED` (403);
 * browsers are sent to the `verification.notice` route (or the route named in the parameter).
 */
export class EnsureEmailIsVerified {
  async handle(
    ctx: HttpContext,
    next: NextFn,
    redirectRoute = 'verification.notice',
  ): Promise<void> {
    const user = (await ctx.auth.user()) as { hasVerifiedEmail?: () => boolean } | undefined
    if (
      user === undefined ||
      (typeof user.hasVerifiedEmail === 'function' && !user.hasVerifiedEmail())
    ) {
      throw new EmailNotVerifiedException(routeUrl(ctx, redirectRoute))
    }
    await next()
  }
}

/** The session key of the last password confirmation (Unix seconds), as in Laravel. */
export const PASSWORD_CONFIRMED_AT = 'auth.password_confirmed_at'

/**
 * Needs the password confirmed within `passwordTimeout` (default 3 hours), like Laravel's
 * `RequirePassword`: `.middleware(['auth', 'password.confirm'])`. Otherwise JSON clients get 423
 * and browsers go to the `password.confirm` page, then back. Record a confirmation with
 * `ctx.session.passwordConfirmed()`.
 */
export class RequirePassword {
  async handle(ctx: HttpContext, next: NextFn, redirectRoute = 'password.confirm'): Promise<void> {
    const confirmedAt = Number(ctx.session.get(PASSWORD_CONFIRMED_AT, 0))
    const timeout = ctx.container.make(AuthManager).config.passwordTimeout
    if (Number.isFinite(confirmedAt) && Date.now() - confirmedAt * 1000 < timeout) {
      await next()
      return
    }
    throw new PasswordConfirmationRequiredException(routeUrl(ctx, redirectRoute))
  }
}

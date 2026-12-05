import { Application } from '@amphion/core'
import { type HttpContext, httpSetup, type NextFn, Router, UrlGenerator } from '@amphion/http'
import { authRedirects, type RedirectTarget } from './augment.ts'
import { AuthenticationException, MissingAbilityException } from './errors.ts'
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

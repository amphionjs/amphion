import { HttpContext, MiddlewareConfig } from '@amphion/http'
import { Authenticator } from './authenticator.ts'
import { AuthNotAvailableException } from './errors.ts'
import { AuthManager } from './manager.ts'

// Adds ctx.auth and Laravel 11's redirectGuestsTo() / redirectUsersTo(), each defined once.

/** Where a redirect goes: a path, or a function of the request. */
export type RedirectTarget = string | ((ctx: HttpContext) => string | undefined)

/** Where the `auth` and `guest` middleware send browsers. */
export interface AuthRedirects {
  /** Guests on a page that needs a login. Default: the `login` route, if there is one. */
  guests?: RedirectTarget
  /** Logged-in users on a guest page (a login form). Default: the `dashboard` route, else `/`. */
  users?: RedirectTarget
}

const redirects = new WeakMap<MiddlewareConfig, AuthRedirects>()

/** The redirects the app set for this middleware config. */
export function authRedirects(config: MiddlewareConfig): AuthRedirects {
  return redirects.get(config) ?? {}
}

declare module '@amphion/http' {
  interface HttpContext {
    /** The request's authentication: `await ctx.auth.user()`, `ctx.auth.guard('api')`. */
    readonly auth: Authenticator
  }

  interface MiddlewareConfig {
    /**
     * Where the `auth` middleware sends guests, like Laravel 11's `redirectGuestsTo()`:
     * `middleware.redirectGuestsTo('/login')`.
     */
    redirectGuestsTo(target: RedirectTarget): this
    /** Where the `guest` middleware sends logged-in users: `middleware.redirectUsersTo('/home')`. */
    redirectUsersTo(target: RedirectTarget): this
    /** Both at once: `middleware.redirectTo({ guests: '/login', users: '/home' })`. */
    redirectTo(targets: AuthRedirects): this
  }
}

if (!Object.hasOwn(HttpContext.prototype, 'auth')) {
  HttpContext.getter(
    'auth',
    (ctx) => {
      if (!ctx.container.bound(AuthManager)) {
        throw new AuthNotAvailableException('Authentication is not set up.')
      }
      return new Authenticator(ctx, ctx.container.make(AuthManager))
    },
    { singleton: true },
  )
}

function define(name: string, value: (this: MiddlewareConfig, ...args: never[]) => unknown): void {
  if (Object.hasOwn(MiddlewareConfig.prototype, name)) return
  Object.defineProperty(MiddlewareConfig.prototype, name, {
    configurable: true,
    writable: true,
    enumerable: false,
    value,
  })
}

define('redirectGuestsTo', function (this: MiddlewareConfig, target: RedirectTarget) {
  redirects.set(this, { ...redirects.get(this), guests: target })
  return this
})
define('redirectUsersTo', function (this: MiddlewareConfig, target: RedirectTarget) {
  redirects.set(this, { ...redirects.get(this), users: target })
  return this
})
define('redirectTo', function (this: MiddlewareConfig, targets: AuthRedirects) {
  redirects.set(this, { ...redirects.get(this), ...targets })
  return this
})

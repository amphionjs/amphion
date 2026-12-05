import { Application, RequestContext } from '@amphion/core'
import { HttpContext } from '@amphion/http'
import type { Authenticator } from './authenticator.ts'
import { AuthNotAvailableException } from './errors.ts'
import { AuthManager } from './manager.ts'

/** The app's auth manager, or `E_AUTH_NOT_AVAILABLE`. */
export function authManager(): AuthManager {
  const app = Application.getInstance()
  if (!app?.bound(AuthManager)) {
    throw new AuthNotAvailableException('Authentication is not set up.')
  }
  return app.make(AuthManager)
}

/** The current request's authentication (`ctx.auth`), or `E_AUTH_NOT_AVAILABLE`. */
export function auth(): Authenticator {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
  if (ctx === undefined) {
    throw new AuthNotAvailableException('Auth is only available while a request is handled.')
  }
  return ctx.auth
}

/** The setup methods `Auth` forwards to the {@link AuthManager} instead of the request. */
const MANAGER_METHODS = new Set<PropertyKey>([
  'extend',
  'provider',
  'on',
  'emit',
  'createUserProvider',
  'sessionGuards',
  'config',
])

/** What the `Auth` facade offers: the request's authentication plus the manager's setup. */
export type AuthFacade = Authenticator & Pick<AuthManager, 'extend' | 'provider' | 'on' | 'emit'>

/**
 * Authentication, like Laravel's `Auth` facade. Inside a request it is the request's
 * `ctx.auth`; `Auth.extend()`, `Auth.provider()` and `Auth.on()` set up the app and work
 * anywhere.
 *
 * ```ts
 * import { Auth } from '@amphion/auth'
 *
 * const user = await Auth.user()
 * Auth.on('login', ({ user }) => console.log(`${user.getAuthIdentifier()} logged in`))
 * ```
 */
export const Auth: AuthFacade = new Proxy({} as AuthFacade, {
  get(_target, property) {
    const target: object = MANAGER_METHODS.has(property) ? authManager() : auth()
    const value = Reflect.get(target, property, target) as unknown
    return typeof value === 'function' ? value.bind(target) : value
  },
})

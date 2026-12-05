import { AuthNotAvailableException } from '@amphion/auth'
import { Application } from '@amphion/core'
import { AccessGate } from './gate.ts'

/** The app's gate, or `E_AUTH_NOT_AVAILABLE` without `AuthorizationServiceProvider`. */
export function gate(): AccessGate {
  const app = Application.getInstance()
  if (!app?.bound(AccessGate)) {
    throw new AuthNotAvailableException('Authorization is not set up.', {
      help: 'Add AuthorizationServiceProvider from @amphion/authorization to bootstrap/providers.ts.',
    })
  }
  return app.make(AccessGate)
}

/**
 * Gates and policies, like Laravel's `Gate` facade. Checks use the current request's user;
 * `Gate.forUser(user)` checks for another one.
 *
 * ```ts
 * import { Gate } from '@amphion/authorization'
 *
 * Gate.define('view-reports', (user: User) => user.is_admin)
 * if (await Gate.denies('view-reports')) abort(403)
 * ```
 */
export const Gate: AccessGate = new Proxy({} as AccessGate, {
  get(_target, property) {
    const instance = gate()
    const value = Reflect.get(instance, property, instance) as unknown
    return typeof value === 'function' ? value.bind(instance) : value
  },
})

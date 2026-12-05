import { Application } from '@amphion/core'
import { HashNotRegisteredException } from './errors.ts'
import { HashManager } from './manager.ts'

/** The app's hash manager, or `E_HASH_NOT_REGISTERED`. */
export function hashManager(): HashManager {
  const app = Application.getInstance()
  if (!app?.bound(HashManager)) {
    throw new HashNotRegisteredException('Hashing is not available.')
  }
  return app.make(HashManager)
}

/**
 * Password hashing, like Laravel's `Hash` facade:
 *
 * ```ts
 * import { Hash } from '@amphion/hash'
 *
 * const hashed = await Hash.make(password)
 * if (await Hash.check(password, user.password)) {
 *   if (Hash.needsRehash(user.password)) user.password = await Hash.make(password)
 * }
 * ```
 *
 * Each access forwards to the `HashManager` of the current application.
 */
export const Hash: HashManager = new Proxy({} as HashManager, {
  get(_target, property) {
    const manager = hashManager()
    const value = Reflect.get(manager, property, manager) as unknown
    return typeof value === 'function' ? value.bind(manager) : value
  },
})

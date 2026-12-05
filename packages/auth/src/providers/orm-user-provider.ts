import { timingSafeEqual } from 'node:crypto'
import type { HashManager } from '@amphion/hash'
import { Model, type ModelClass } from '@amphion/orm'
import type { ModelReference } from '../config.ts'
import type { AuthenticatableContract, Credentials, UserProvider } from '../contracts.ts'
import { InvalidAuthConfigException } from '../errors.ts'

type UserModel = Model & AuthenticatableContract

/** True when a credential key is a password, which is never used to find the user. */
function isPasswordKey(key: string): boolean {
  return key.toLowerCase().includes('password')
}

/** Compares two strings in constant time. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Finds users through a model, like Laravel's `EloquentUserProvider`. The model should extend
 * `Authenticatable`.
 */
export class OrmUserProvider implements UserProvider<UserModel> {
  readonly #reference: ModelReference
  readonly #hasher: HashManager
  #model: ModelClass | undefined

  constructor(model: ModelReference, hasher: HashManager) {
    this.#reference = model
    this.#hasher = hasher
  }

  /** The model class, imported on first use when the config gives a loader. */
  async model(): Promise<ModelClass> {
    if (this.#model !== undefined) return this.#model
    const reference = this.#reference
    let resolved: unknown = reference
    if (typeof reference === 'function' && !(reference.prototype instanceof Model)) {
      resolved = await (reference as () => unknown)()
      if (resolved !== null && typeof resolved === 'object' && 'default' in resolved) {
        resolved = (resolved as { default: unknown }).default
      }
    }
    if (typeof resolved !== 'function' || !(resolved.prototype instanceof Model)) {
      throw new InvalidAuthConfigException('The orm user provider needs a model class.')
    }
    this.#model = resolved as ModelClass
    return this.#model
  }

  async retrieveById(id: unknown): Promise<UserModel | undefined> {
    if (id === null || id === undefined || id === '') return undefined
    const Class = await this.model()
    return (await Class.query().whereKey(id).first()) as UserModel | undefined
  }

  async retrieveByToken(id: unknown, token: string): Promise<UserModel | undefined> {
    const user = await this.retrieveById(id)
    const stored = user?.getRememberToken()
    if (user === undefined || stored === null || stored === undefined || token === '') {
      return undefined
    }
    return safeEqual(stored, token) ? user : undefined
  }

  async updateRememberToken(user: UserModel, token: string): Promise<void> {
    user.setRememberToken(token)
    // Like Laravel, without touching updated_at or firing model events.
    const Class = user.constructor as ModelClass
    await Class.queryWithoutScopes()
      .whereKey(user.getKey())
      .toBase()
      .update({ [user.getRememberTokenName()]: token })
    user.syncOriginalAttribute(user.getRememberTokenName())
  }

  async retrieveByCredentials(credentials: Credentials): Promise<UserModel | undefined> {
    const entries = Object.entries(credentials).filter(([key]) => !isPasswordKey(key))
    if (entries.length === 0) return undefined
    const Class = await this.model()
    const query = Class.query()
    for (const [key, value] of entries) {
      if (Array.isArray(value)) query.whereIn(key, value)
      else if (value === null || value === undefined) return undefined
      else query.where(key, value as string | number | boolean)
    }
    return (await query.first()) as UserModel | undefined
  }

  async validateCredentials(user: UserModel, credentials: Credentials): Promise<boolean> {
    const password = credentials[user.getAuthPasswordName()] ?? credentials.password
    if (typeof password !== 'string' || password === '') return false
    return this.#hasher.check(password, user.getAuthPassword())
  }

  async rehashPasswordIfRequired(
    user: UserModel,
    credentials: Credentials,
    force = false,
  ): Promise<void> {
    const password = credentials[user.getAuthPasswordName()] ?? credentials.password
    if (typeof password !== 'string') return
    if (!force && !this.#hasher.needsRehash(user.getAuthPassword())) return
    user.setAttribute(user.getAuthPasswordName(), await this.#hasher.make(password))
    await user.save()
  }
}

import { Application, Collection, collect } from '@amphion/core'
import { normalizeValue } from '@amphion/database'
import { Encrypter } from '@amphion/encryption'
import { OrmException } from './errors.ts'
import { toInstant, toPlainDate } from './temporal.ts'

/** The built-in casts, as in Laravel's `$casts`. */
export type BuiltInCast =
  | 'int'
  | 'integer'
  | 'float'
  | 'double'
  | 'real'
  | `decimal:${number}`
  | 'string'
  | 'bool'
  | 'boolean'
  | 'json'
  | 'array'
  | 'object'
  | 'collection'
  | 'date'
  | 'datetime'
  | 'immutable_datetime'
  | 'timestamp'
  | 'encrypted'
  | 'encrypted:json'
  | 'encrypted:array'
  | 'encrypted:object'
  | 'encrypted:collection'
  | 'hashed'

/**
 * A custom cast, like Laravel's `CastsAttributes`: `get` turns the stored value into what the
 * model holds, `set` turns it back into what the database stores.
 *
 * ```ts
 * class Money implements CastsAttributes<number, number> {
 *   get(value: unknown) { return Number(value) / 100 }
 *   set(value: number) { return Math.round(value * 100) }
 * }
 * static casts = { price: new Money() }
 * ```
 */
export interface CastsAttributes<TGet = unknown, TSet = TGet> {
  get(value: unknown, key: string, attributes: Readonly<Record<string, unknown>>): TGet
  set(value: TSet, key: string, attributes: Readonly<Record<string, unknown>>): unknown
}

/** A cast: a built-in name, a custom cast object, or a class of one. */
export type Cast = BuiltInCast | CastsAttributes | (new () => CastsAttributes)

/** The casts of a model: `static casts = { is_admin: 'boolean' } as const`. */
export type Casts = Readonly<Record<string, Cast>>

const customCache = new WeakMap<new () => CastsAttributes, CastsAttributes>()

function custom(cast: Cast): CastsAttributes | undefined {
  if (typeof cast === 'string') return undefined
  if (typeof cast === 'function') {
    let instance = customCache.get(cast)
    if (instance === undefined) {
      instance = new cast()
      customCache.set(cast, instance)
    }
    return instance
  }
  return cast
}

function encrypter(): Encrypter {
  const app = Application.getInstance()
  if (!app?.bound(Encrypter)) {
    throw new OrmException('The encrypted casts need the encrypter.', {
      help: 'Add EncryptionServiceProvider to bootstrap/providers.ts and set APP_KEY.',
    })
  }
  return app.make(Encrypter)
}

/** What the `hashed` cast needs from `@amphion/hash`'s `HashManager`. */
export interface PasswordHasher {
  make(value: string): Promise<string>
  isHashed(value: string): boolean
  info(hashedValue: string): { algorithm: string }
  getDefaultDriver(): string
}

/**
 * The hash manager's container alias (`HASH_MANAGER_KEY` in @amphion/hash). The ORM finds it
 * by key instead of importing @amphion/hash, so apps that never hash do not load argon2.
 */
const HASH_MANAGER_KEY = Symbol.for('amphion.hash.manager')

/** The hash manager, for the `hashed` cast. */
export function hasher(): PasswordHasher {
  const app = Application.getInstance()
  if (!app?.bound(HASH_MANAGER_KEY)) {
    throw new OrmException('The hashed cast needs the hash manager.', {
      help: 'Add HashServiceProvider from @amphion/hash to bootstrap/providers.ts.',
    })
  }
  return app.make(HASH_MANAGER_KEY) as PasswordHasher
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'string') return value === '1' || value === 't' || value === 'true'
  return Boolean(value)
}

function baseType(cast: BuiltInCast): string {
  return cast.startsWith('decimal:') ? 'decimal' : cast
}

/**
 * The value a model holds for what the database returned. `null` stays `null` for every
 * built-in cast.
 */
export function castFromDatabase(
  cast: Cast,
  value: unknown,
  key: string,
  attributes: Readonly<Record<string, unknown>>,
): unknown {
  const customCast = custom(cast)
  if (customCast) return customCast.get(value, key, attributes)
  if (value === null || value === undefined) return null
  const type = cast as BuiltInCast
  if (type.startsWith('encrypted')) {
    const plain =
      type === 'encrypted'
        ? encrypter().decryptString(String(value))
        : encrypter().decrypt(String(value))
    return type === 'encrypted:collection' ? collect(plain as unknown[]) : plain
  }
  return castValue(type, value)
}

/**
 * The value a model holds after an assignment (`post.votes = '5'` holds 5). Dates become
 * Temporal values. Encrypted and custom casts keep the value as given.
 */
export function castForAssignment(cast: Cast, value: unknown): unknown {
  if (custom(cast) || value === null || value === undefined) return value ?? null
  const type = cast as BuiltInCast
  if (type.startsWith('encrypted')) return value
  return castValue(type, value)
}

function castValue(type: BuiltInCast, value: unknown): unknown {
  switch (baseType(type)) {
    case 'int':
    case 'integer':
      return typeof value === 'number' ? Math.trunc(value) : Number.parseInt(String(value), 10)
    case 'float':
    case 'double':
    case 'real':
      return Number(value)
    case 'decimal': {
      const digits = Number(type.slice('decimal:'.length))
      return Number(value).toFixed(digits)
    }
    case 'string':
      return String(value)
    case 'bool':
    case 'boolean':
      return toBoolean(value)
    case 'json':
    case 'array':
    case 'object':
      return parseJson(value)
    case 'collection': {
      if (value instanceof Collection) return value
      const parsed = parseJson(value)
      return collect(Array.isArray(parsed) ? parsed : [parsed])
    }
    case 'date':
      return toPlainDate(value)
    case 'datetime':
    case 'immutable_datetime':
    case 'timestamp':
      return toInstant(value)
    default:
      return value
  }
}

/** What the database stores for a value the model holds. */
export function castToDatabase(
  cast: Cast | undefined,
  value: unknown,
  key: string,
  attributes: Readonly<Record<string, unknown>>,
): unknown {
  if (cast === undefined) return plainToDatabase(value)
  const customCast = custom(cast)
  if (customCast) return customCast.set(value, key, attributes)
  if (value === null || value === undefined) return null
  const type = cast as BuiltInCast
  if (type.startsWith('encrypted')) {
    if (type === 'encrypted') return encrypter().encryptString(String(value))
    return encrypter().encrypt(value instanceof Collection ? value.all() : value)
  }
  switch (baseType(type)) {
    case 'json':
    case 'array':
    case 'object':
      return JSON.stringify(value)
    case 'collection':
      return JSON.stringify(value instanceof Collection ? value.all() : value)
    case 'date':
      return toPlainDate(value)?.toString() ?? null
    case 'datetime':
    case 'immutable_datetime':
    case 'timestamp':
      return normalizeValue(toInstant(value))
    default:
      return plainToDatabase(castValue(type, value))
  }
}

function plainToDatabase(value: unknown): unknown {
  if (value instanceof Collection) return JSON.stringify(value.all())
  return normalizeValue(value)
}

/**
 * A string that is equal for two values exactly when the database would store the same thing,
 * so dirty checks see changes inside JSON objects and ignore new Temporal objects for the
 * same instant. Encrypted values compare by their plain text.
 */
export function comparable(cast: Cast | undefined, value: unknown, key: string): string {
  let form: unknown
  if (cast !== undefined && typeof cast === 'string' && cast.startsWith('encrypted')) {
    form = value instanceof Collection ? value.all() : value
  } else {
    form = castToDatabase(cast, value, key, {})
  }
  if (typeof form === 'bigint') return `n:${form}`
  if (ArrayBuffer.isView(form))
    return `b:${Buffer.from(form.buffer, form.byteOffset, form.byteLength).toString('base64')}`
  if (form !== null && typeof form === 'object') return `j:${JSON.stringify(form)}`
  return `${typeof form}:${String(form)}`
}

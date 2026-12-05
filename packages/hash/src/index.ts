/**
 * @amphion/hash: password hashing, like Laravel's `Hash` facade. argon2id by default (the
 * `argon2` package), with bcrypt (bcryptjs) and scrypt (`node:crypto`) drivers.
 */

export { defineHashingConfig, type HashDriverName, type HashingConfig } from './config.ts'
export { Argon2Hasher, type Argon2Options, type Argon2Variant } from './drivers/argon2.ts'
export { BcryptHasher, type BcryptOptions } from './drivers/bcrypt.ts'
export type { Hasher, HashInfo } from './drivers/hasher.ts'
export { ScryptHasher, type ScryptOptions } from './drivers/scrypt.ts'
export {
  HashNotRegisteredException,
  PasswordTooLongException,
  UnknownHashDriverException,
} from './errors.ts'
export { Hash, hashManager } from './facade.ts'
export { type HasherFactory, HashManager } from './manager.ts'
export { HASH_MANAGER_KEY, HashServiceProvider } from './provider.ts'

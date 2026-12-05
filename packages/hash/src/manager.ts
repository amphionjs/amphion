import type { HashDriverName, HashingConfig } from './config.ts'
import { Argon2Hasher } from './drivers/argon2.ts'
import { BcryptHasher } from './drivers/bcrypt.ts'
import type { Hasher, HashInfo } from './drivers/hasher.ts'
import { ScryptHasher } from './drivers/scrypt.ts'
import { UnknownHashDriverException } from './errors.ts'

/** Builds a driver from the hashing config. */
export type HasherFactory = (config: HashingConfig) => Hasher

/**
 * The hash manager behind the `Hash` facade, like Laravel's `HashManager`. New hashes use the
 * configured driver (argon2id by default).
 *
 * `check()` finds the driver from the hash itself, so an app can verify bcrypt hashes from a
 * Laravel app, or scrypt hashes from an older setting, while it makes argon2id ones.
 * `needsRehash()` is true for those, so the app can upgrade a hash at the next login.
 * (Laravel's `check()` uses only the configured driver.)
 */
export class HashManager implements Hasher {
  readonly #config: HashingConfig
  readonly #factories = new Map<string, HasherFactory>([
    ['argon2id', (config) => new Argon2Hasher(config.argon, 'argon2id')],
    ['argon2i', (config) => new Argon2Hasher(config.argon, 'argon2i')],
    ['bcrypt', (config) => new BcryptHasher(config.bcrypt)],
    ['scrypt', (config) => new ScryptHasher(config.scrypt)],
  ])
  readonly #drivers = new Map<string, Hasher>()

  constructor(config: HashingConfig = {}) {
    this.#config = config
  }

  /** The name of the driver new hashes use. */
  getDefaultDriver(): string {
    return this.#config.driver ?? 'argon2id'
  }

  /** A driver by name (the default one without a name). */
  driver(name: HashDriverName | (string & {}) = this.getDefaultDriver()): Hasher {
    let driver = this.#drivers.get(name)
    if (driver === undefined) {
      const factory = this.#factories.get(name)
      if (factory === undefined) {
        throw new UnknownHashDriverException(`There is no hash driver named "${name}".`)
      }
      driver = factory(this.#config)
      this.#drivers.set(name, driver)
    }
    return driver
  }

  /** Adds a driver, like Laravel's `Hash::extend()`. */
  extend(name: string, factory: HasherFactory): this {
    this.#factories.set(name, factory)
    this.#drivers.delete(name)
    return this
  }

  /** Hashes a value with the default driver: `await Hash.make(password)`. */
  make(value: string): Promise<string> {
    return this.driver().make(value)
  }

  /**
   * Checks a value against a hash, with the driver that made it. `false` for an empty, unknown
   * or malformed hash, so a plain-text value stored by mistake never matches.
   */
  async check(value: string, hashedValue: string | null | undefined): Promise<boolean> {
    if (typeof hashedValue !== 'string' || hashedValue === '') return false
    const driver = this.#owner(hashedValue)
    return driver === undefined ? false : driver.check(value, hashedValue)
  }

  /** True when the hash was made by another driver or with other parameters than the current ones. */
  needsRehash(hashedValue: string): boolean {
    return this.driver().needsRehash(hashedValue)
  }

  /** True when a known driver made the value. */
  owns(hashedValue: string): boolean {
    return this.#owner(hashedValue) !== undefined
  }

  /** True when the value is a hash a known driver made, like Laravel's `Hash::isHashed()`. */
  isHashed(value: string): boolean {
    return this.owns(value)
  }

  /** The algorithm and parameters of a hash, like Laravel's `Hash::info()`. */
  info(hashedValue: string): HashInfo {
    return this.#owner(hashedValue)?.info(hashedValue) ?? { algorithm: 'unknown', options: {} }
  }

  #owner(hashedValue: string): Hasher | undefined {
    const current = this.driver()
    if (current.owns(hashedValue)) return current
    for (const name of this.#factories.keys()) {
      const driver = this.driver(name)
      if (driver.owns(hashedValue)) return driver
    }
    return undefined
  }
}

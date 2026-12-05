/** What `Hash.info()` tells about a hash, like PHP's `password_get_info()`. */
export interface HashInfo {
  /** The algorithm: `argon2id`, `argon2i`, `bcrypt` or `scrypt`; `unknown` for anything else. */
  algorithm: string
  /** The cost parameters stored in the hash, such as `{ rounds: 12 }` or `{ memory, time, threads }`. */
  options: Record<string, number>
}

/** A hashing driver. Every driver salts each hash and stores its parameters in the string. */
export interface Hasher {
  /** Hashes a value. */
  make(value: string): Promise<string>
  /** Checks a value against a hash this driver made. `false` for a hash of another kind. */
  check(value: string, hashedValue: string): Promise<boolean>
  /** True when the hash was made with other parameters than the current ones. */
  needsRehash(hashedValue: string): boolean
  /** True when this driver made the hash (from its prefix). */
  owns(hashedValue: string): boolean
  /** The algorithm and parameters of a hash this driver made. */
  info(hashedValue: string): HashInfo
}

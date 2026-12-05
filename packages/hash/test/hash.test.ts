import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Argon2Hasher,
  BcryptHasher,
  Hash,
  HashManager,
  HashNotRegisteredException,
  HashServiceProvider,
  PasswordTooLongException,
  ScryptHasher,
  UnknownHashDriverException,
} from '../src/index.ts'
import { formatPhc, parsePhc } from '../src/phc.ts'

// Made by PHP 8.3's password_hash('secret-password', ...), as Laravel's Hash facade does.
const PHP_BCRYPT = '$2y$10$VSx59mSo0n1/wud1K7/a0OEizcB4uQ2aaAayZnIUslV7hAfjBNiwa'
const PHP_ARGON2ID =
  '$argon2id$v=19$m=65536,t=4,p=1$eGpXb2QwY2JpN0V4OFhPVg$uthrEVrlbSy+ZFD0beae6w/5GsNIhtrpUj3BwMYS+e0'
const PHP_ARGON2I =
  '$argon2i$v=19$m=65536,t=4,p=1$QzRlWnQ4dDZPeDlJbC4zdg$MJJsYXa85uNzuXFEf8OubBh6Rijqgojrdx7upQjBuuY'

// RFC 7914 section 12: scrypt('password', 'NaCl', N=1024, r=8, p=16, dkLen=64).
const RFC_SCRYPT = formatPhc({
  id: 'scrypt',
  version: undefined,
  params: { n: 1024, r: 8, p: 16 },
  salt: Buffer.from('NaCl'),
  hash: Buffer.from(
    'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640',
    'hex',
  ),
})

// Cheap parameters keep the suite fast; the defaults are checked separately.
const fast = new HashManager({
  argon: { memory: 1024, time: 1, threads: 1 },
  bcrypt: { rounds: 4 },
  scrypt: { cost: 1024 },
})

afterEach(() => {
  Container.setInstance(undefined)
})

describe('HashManager', () => {
  it('makes argon2id hashes by default and checks them', async () => {
    const hash = await fast.make('secret')
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/)
    expect(await fast.check('secret', hash)).toBe(true)
    expect(await fast.check('Secret', hash)).toBe(false)
  })

  it('salts every hash', async () => {
    expect(await fast.make('secret')).not.toBe(await fast.make('secret'))
  })

  it("uses Laravel's argon2id costs by default", async () => {
    const hash = await new HashManager().make('secret')
    expect(new HashManager().info(hash)).toEqual({
      algorithm: 'argon2id',
      options: { memory: 65536, time: 4, threads: 1 },
    })
  })

  it.each([
    ['bcrypt ($2y$)', PHP_BCRYPT],
    ['argon2id', PHP_ARGON2ID],
    ['argon2i', PHP_ARGON2I],
  ])('verifies a %s hash made by PHP', async (_name, hash) => {
    expect(await fast.check('secret-password', hash)).toBe(true)
    expect(await fast.check('secret-passwort', hash)).toBe(false)
    expect(fast.isHashed(hash)).toBe(true)
  })

  it('verifies the RFC 7914 scrypt test vector', async () => {
    expect(await fast.check('password', RFC_SCRYPT)).toBe(true)
    expect(await fast.check('passwort', RFC_SCRYPT)).toBe(false)
  })

  it.each([
    ['an empty hash', ''],
    ['null', null],
    ['undefined', undefined],
    ['the plain value itself', 'secret'],
    ['an unknown format', '$md5$abc'],
    ['a damaged argon2 hash', '$argon2id$v=19$m=65536,t=4,p=1$c2FsdA$'],
    ['a damaged bcrypt hash', '$2y$10$short'],
  ])('fails, without throwing, for %s', async (_name, hash) => {
    expect(await fast.check('secret', hash)).toBe(false)
  })

  it('needs a rehash for another algorithm or other costs', async () => {
    const hash = await fast.make('secret')
    expect(fast.needsRehash(hash)).toBe(false)
    expect(fast.needsRehash(PHP_BCRYPT)).toBe(true)
    expect(fast.needsRehash(PHP_ARGON2ID)).toBe(true)
    expect(new HashManager().needsRehash(PHP_ARGON2ID)).toBe(false)
    expect(new HashManager().needsRehash(PHP_ARGON2I)).toBe(true)
    expect(fast.needsRehash('plain')).toBe(true)
  })

  it('reports info on each kind of hash', () => {
    expect(fast.info(PHP_BCRYPT)).toEqual({ algorithm: 'bcrypt', options: { rounds: 10 } })
    expect(fast.info(RFC_SCRYPT)).toEqual({
      algorithm: 'scrypt',
      options: { cost: 1024, blockSize: 8, parallelization: 16 },
    })
    expect(fast.info('plain')).toEqual({ algorithm: 'unknown', options: {} })
    expect(fast.isHashed('plain')).toBe(false)
  })

  it('switches the default driver from config', async () => {
    const bcrypt = new HashManager({ driver: 'bcrypt', bcrypt: { rounds: 4 } })
    const hash = await bcrypt.make('secret')
    expect(hash).toMatch(/^\$2b\$04\$/)
    expect(await bcrypt.check('secret', hash)).toBe(true)
    expect(bcrypt.needsRehash(hash)).toBe(false)
    expect(bcrypt.needsRehash(PHP_BCRYPT)).toBe(true)
  })

  it('refuses an unknown driver', () => {
    expect(() => new HashManager({ driver: 'md5' }).make('x')).toThrow(UnknownHashDriverException)
  })

  it('accepts drivers through extend()', async () => {
    const reverse = (value: string) => `$reverse$${[...value].reverse().join('')}`
    const manager = new HashManager({ driver: 'reverse' }).extend('reverse', () => ({
      make: async (value) => reverse(value),
      check: async (value, hash) => hash === reverse(value),
      needsRehash: () => false,
      owns: (hash) => hash.startsWith('$reverse$'),
      info: () => ({ algorithm: 'reverse', options: {} }),
    }))
    expect(await manager.make('abc')).toBe('$reverse$cba')
    expect(await manager.check('abc', '$reverse$cba')).toBe(true)
  })
})

describe('BcryptHasher', () => {
  it('refuses to hash more than 72 bytes, with a rejected promise', async () => {
    const hasher = new BcryptHasher({ rounds: 4 })
    await expect(hasher.make('x'.repeat(73))).rejects.toThrow(PasswordTooLongException)
    // 'é' is two bytes: 37 of them are 74 bytes.
    await expect(hasher.make('é'.repeat(37))).rejects.toThrow(PasswordTooLongException)
  })

  it('does not match a longer value that shares the first 72 bytes', async () => {
    const hasher = new BcryptHasher({ rounds: 4 })
    const hash = await hasher.make('x'.repeat(72))
    expect(await hasher.check('x'.repeat(72), hash)).toBe(true)
    expect(await hasher.check(`${'x'.repeat(72)}y`, hash)).toBe(false)
  })
})

describe('ScryptHasher', () => {
  it('round-trips with its own PHC string', async () => {
    const hasher = new ScryptHasher({ cost: 1024 })
    const hash = await hasher.make('secret')
    expect(hash).toMatch(/^\$scrypt\$n=1024,r=8,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{86}$/)
    expect(await hasher.check('secret', hash)).toBe(true)
    expect(hasher.needsRehash(hash)).toBe(false)
    expect(new ScryptHasher().needsRehash(hash)).toBe(true)
  })

  it('refuses hashes with costs that would exhaust the server', async () => {
    const hasher = new ScryptHasher()
    expect(await hasher.check('password', RFC_SCRYPT.replace('n=1024', 'n=1073741824'))).toBe(false)
    expect(await hasher.check('password', RFC_SCRYPT.replace('n=1024', 'n=1000'))).toBe(false)
    // Each parameter alone is plausible; together they would need 4 GiB.
    const huge = RFC_SCRYPT.replace('n=1024,r=8,p=16', 'n=1048576,r=32,p=1')
    expect(await hasher.check('password', huge)).toBe(false)
  })
})

describe('Argon2Hasher', () => {
  it('does not claim other hashes', () => {
    expect(new Argon2Hasher().owns(PHP_BCRYPT)).toBe(false)
    expect(new Argon2Hasher().owns(PHP_ARGON2ID)).toBe(true)
  })
})

describe('PHC strings', () => {
  it('parse and format back to the same string', () => {
    const parsed = parsePhc(PHP_ARGON2ID)
    expect(parsed).toBeDefined()
    if (parsed) expect(formatPhc(parsed)).toBe(PHP_ARGON2ID)
    expect(parsePhc('not a hash')).toBeUndefined()
  })
})

describe('Hash facade', () => {
  it("forwards to the app's manager, configured from config/hashing.ts", async () => {
    const app = Application.configure({ basePath: import.meta.dirname })
      .withProviders([HashServiceProvider])
      .withConfig({ hashing: { driver: 'scrypt', scrypt: { cost: 1024 } } })
      .create()
    await app.boot()
    const hash = await Hash.make('secret')
    expect(hash.startsWith('$scrypt$n=1024,')).toBe(true)
    expect(await Hash.check('secret', hash)).toBe(true)
    // Packages that do not import @amphion/hash find the manager by its Symbol.for key.
    expect(app.make(Symbol.for('amphion.hash.manager'))).toBe(app.make(HashManager))
  })

  it('throws E_HASH_NOT_REGISTERED without the provider', () => {
    expect(() => Hash.make('x')).toThrow(HashNotRegisteredException)
  })
})

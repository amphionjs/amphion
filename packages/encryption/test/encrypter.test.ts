import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DecryptException,
  Encrypter,
  generateKey,
  InvalidAppKeyException,
  MissingAppKeyException,
  parseKey,
} from '../src/index.ts'

const key = generateKey()
const encrypter = new Encrypter({ key })

/** Flips one bit of one base64url part of a payload. */
function tamper(payload: string, part: 0 | 1 | 2): string {
  const parts = payload.split('.')
  const bytes = Buffer.from(parts[part] as string, 'base64url')
  bytes[0] = (bytes[0] as number) ^ 1
  parts[part] = bytes.toString('base64url')
  return parts.join('.')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('keys', () => {
  it('generates base64 keys of 32 bytes, different each time', () => {
    const generated = generateKey()
    expect(generated).toMatch(/^base64:[A-Za-z0-9+/]{43}=$/)
    expect(parseKey(generated)).toHaveLength(32)
    expect(generateKey()).not.toBe(generated)
  })

  it.each([undefined, null, ''])('reports a missing key (%j) with E_MISSING_APP_KEY', (value) => {
    const error = (() => {
      try {
        new Encrypter({ key: value })
      } catch (caught) {
        return caught as MissingAppKeyException
      }
    })()
    expect(error).toBeInstanceOf(MissingAppKeyException)
    expect(error?.code).toBe('E_MISSING_APP_KEY')
    expect(String(error)).toContain('APP_KEY is not set.')
    expect(error?.help).toBe('Run node lyre.ts key:generate.')
  })

  it.each([
    'not-a-key-but-a-secret-value-123',
    'base64:c2hvcnQ=',
    `base64:${Buffer.alloc(33).toString('base64')}`,
    'base64:!!!!secret-value-with-bad-characters!!!!!!=',
  ])('rejects a bad key without printing it', (value) => {
    let error: InvalidAppKeyException | undefined
    try {
      parseKey(value)
    } catch (caught) {
      error = caught as InvalidAppKeyException
    }
    expect(error).toBeInstanceOf(InvalidAppKeyException)
    expect(error?.code).toBe('E_INVALID_APP_KEY')
    expect(String(error)).not.toContain(value)
    expect(String(error)).not.toContain(value.slice('base64:'.length))
  })

  it('names the previous key that is wrong', () => {
    expect(() => new Encrypter({ key, previousKeys: [generateKey(), 'base64:bad'] })).toThrow(
      'APP_PREVIOUS_KEYS[1]',
    )
  })

  it('accepts raw bytes', () => {
    const bytes = parseKey(key)
    const fromBytes = new Encrypter({ key: bytes })
    expect(encrypter.decrypt(fromBytes.encrypt('x'))).toBe('x')
  })
})

describe('Encrypter', () => {
  it.each([
    'hello',
    '',
    0,
    42.5,
    true,
    null,
    [1, 'two', { three: 3 }],
    { user: { id: 1, roles: ['admin'] }, emoji: 'é😀' },
  ])('round-trips %j', (value) => {
    expect(encrypter.decrypt(encrypter.encrypt(value))).toEqual(value)
  })

  it('uses a new IV for every call', () => {
    const first = encrypter.encrypt('same')
    const second = encrypter.encrypt('same')
    expect(first).not.toBe(second)
    expect(first.split('.')[0]).not.toBe(second.split('.')[0])
  })

  it('makes payloads that are safe in cookies and URLs', () => {
    expect(encrypter.encrypt({ a: 'b'.repeat(100) })).toMatch(
      /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]*){2}$/,
    )
  })

  it.each([0, 1, 2] as const)('rejects a payload with a changed part %i', (part) => {
    const payload = encrypter.encrypt({ admin: false })
    expect(() => encrypter.decrypt(tamper(payload, part))).toThrow(DecryptException)
  })

  it('rejects a truncated authentication tag', () => {
    const [iv, ciphertext, tag] = encrypter.encrypt('secret').split('.') as [string, string, string]
    const short = Buffer.from(tag, 'base64url').subarray(0, 4).toString('base64url')
    expect(() => encrypter.decrypt(`${iv}.${ciphertext}.${short}`)).toThrow(DecryptException)
  })

  it.each(['', 'garbage', 'a.b', 'a.b.c.d', 'a+b.c/d.e=f', '...'])(
    'rejects the malformed payload %j with E_DECRYPT',
    (payload) => {
      try {
        encrypter.decrypt(payload)
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(DecryptException)
        expect((error as DecryptException).code).toBe('E_DECRYPT')
        expect((error as DecryptException).message).toBe('The payload is invalid.')
      }
    },
  )

  it('rejects non-string payloads', () => {
    expect(() => encrypter.decrypt(42 as unknown as string)).toThrow(DecryptException)
  })

  it('rejects payloads made with another key', () => {
    const other = new Encrypter({ key: generateKey() })
    expect(() => encrypter.decrypt(other.encrypt('x'))).toThrow(DecryptException)
  })

  it('binds a payload to its purpose', () => {
    const payload = encrypter.encrypt(1, { purpose: 'cart' })
    expect(encrypter.decrypt(payload, { purpose: 'cart' })).toBe(1)
    expect(() => encrypter.decrypt(payload, { purpose: 'session' })).toThrow(DecryptException)
    expect(() => encrypter.decrypt(payload)).toThrow(DecryptException)
    expect(() => encrypter.decrypt(encrypter.encrypt(1), { purpose: 'cart' })).toThrow(
      DecryptException,
    )
  })

  it('expires payloads made with expiresIn', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T00:00:00Z') })
    const payload = encrypter.encrypt('soon gone', { expiresIn: '1h' })
    vi.setSystemTime(new Date('2026-12-01T00:59:59Z'))
    expect(encrypter.decrypt(payload)).toBe('soon gone')
    vi.setSystemTime(new Date('2026-12-01T01:00:00Z'))
    expect(() => encrypter.decrypt(payload)).toThrow('The payload has expired.')
  })

  it('accepts expiresIn in milliseconds', () => {
    vi.useFakeTimers({ now: 0 })
    const payload = encrypter.encrypt('x', { expiresIn: 1000 })
    vi.setSystemTime(999)
    expect(encrypter.decrypt(payload)).toBe('x')
    vi.setSystemTime(1000)
    expect(() => encrypter.decrypt(payload)).toThrow(DecryptException)
  })

  it('encrypts strings without JSON, and keeps the two modes apart', () => {
    const payload = encrypter.encryptString('{"v":"x"}', { purpose: 'raw' })
    expect(encrypter.decryptString(payload, { purpose: 'raw' })).toBe('{"v":"x"}')
    expect(() => encrypter.decrypt(payload, { purpose: 'raw' })).toThrow(DecryptException)
    expect(() => encrypter.decryptString(encrypter.encrypt('x'))).toThrow(DecryptException)
  })

  it('decrypts values made with a previous key after a rotation', () => {
    const oldKey = generateKey()
    const before = new Encrypter({ key: oldKey }).encrypt({ id: 7 }, { purpose: 'p' })
    const rotated = new Encrypter({ key: generateKey(), previousKeys: [oldKey] })
    expect(rotated.decrypt(before, { purpose: 'p' })).toEqual({ id: 7 })

    // New values use the new key only.
    const after = rotated.encrypt('new')
    expect(() => new Encrypter({ key: oldKey }).decrypt(after)).toThrow(DecryptException)
  })
})

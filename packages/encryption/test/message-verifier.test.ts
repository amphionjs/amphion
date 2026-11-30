import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateKey, MessageVerifier } from '../src/index.ts'

const key = generateKey()
const verifier = new MessageVerifier({ key })

afterEach(() => {
  vi.useRealTimers()
})

describe('MessageVerifier', () => {
  it.each(['hello', 0, false, [1, 2], { user: 1, nested: { list: ['a'] } }])(
    'round-trips %j',
    (value) => {
      expect(verifier.unsign(verifier.sign(value))).toEqual(value)
    },
  )

  it('keeps the value readable but makes it tamper-proof', () => {
    const signed = verifier.sign({ admin: false })
    const [data, mac] = signed.split('.') as [string, string]
    expect(JSON.parse(Buffer.from(data, 'base64url').toString())).toEqual({ v: { admin: false } })

    const forged = Buffer.from(JSON.stringify({ v: { admin: true } })).toString('base64url')
    expect(verifier.unsign(`${forged}.${mac}`)).toBeNull()
  })

  it.each(['', 'no-dot', 'data.', '.sig', 'a.b.c', 'eyJ2IjoxfQ.short', 'eyJ2IjoxfQ.+/+/'])(
    'returns null for the malformed token %j',
    (token) => {
      expect(verifier.unsign(token)).toBeNull()
    },
  )

  it('returns null for non-string tokens', () => {
    expect(verifier.unsign(undefined as unknown as string)).toBeNull()
  })

  it('rejects tokens signed with another key', () => {
    expect(verifier.unsign(new MessageVerifier({ key: generateKey() }).sign('x'))).toBeNull()
  })

  it('binds a token to its purpose', () => {
    const token = verifier.sign(1, { purpose: 'unsubscribe' })
    expect(verifier.unsign(token, { purpose: 'unsubscribe' })).toBe(1)
    expect(verifier.unsign(token, { purpose: 'invite' })).toBeNull()
    expect(verifier.unsign(token)).toBeNull()
    expect(verifier.unsign(verifier.sign(1), { purpose: 'unsubscribe' })).toBeNull()
  })

  it('expires tokens made with expiresIn', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T00:00:00Z') })
    const token = verifier.sign('x', { expiresIn: '7d' })
    vi.setSystemTime(new Date('2026-12-07T23:59:59Z'))
    expect(verifier.unsign(token)).toBe('x')
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'))
    expect(verifier.unsign(token)).toBeNull()
  })

  it('verifies tokens made with a previous key after a rotation', () => {
    const oldKey = generateKey()
    const token = new MessageVerifier({ key: oldKey }).sign('kept')
    const rotated = new MessageVerifier({ key: generateKey(), previousKeys: [oldKey] })
    expect(rotated.unsign(token)).toBe('kept')
    expect(new MessageVerifier({ key: oldKey }).unsign(rotated.sign('new'))).toBeNull()
  })

  it('does not share keys with the encrypter (derived subkeys)', async () => {
    const { Encrypter } = await import('../src/index.ts')
    const payload = new Encrypter({ key }).encrypt('x')
    expect(verifier.unsign(payload)).toBeNull()
  })

  describe('raw signatures', () => {
    const url = 'https://example.com/unsubscribe/1?expires=1764547200'

    it('signs and checks a string', () => {
      const signature = verifier.signature(url)
      expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(verifier.check(url, signature)).toBe(true)
      expect(verifier.check(`${url}0`, signature)).toBe(false)
      expect(verifier.check(url, signature.slice(1))).toBe(false)
      expect(verifier.check(url, '')).toBe(false)
    })

    it('checks signatures made with a previous key', () => {
      const oldKey = generateKey()
      const signature = new MessageVerifier({ key: oldKey }).signature(url)
      const rotated = new MessageVerifier({ key: generateKey(), previousKeys: [oldKey] })
      expect(rotated.check(url, signature)).toBe(true)
    })

    it('keeps raw signatures and signed tokens apart', () => {
      const token = verifier.sign('x')
      const [data, mac] = token.split('.') as [string, string]
      expect(verifier.check(data, mac)).toBe(false)
      expect(verifier.unsign(`${data}.${verifier.signature(data)}`)).toBeNull()
    })
  })
})

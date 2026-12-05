import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Model } from '@amphion/orm'

/** SHA-256 of a token's secret, as stored. */
export function hashToken(plain: string): string {
  return createHash('sha256').update(plain).digest('hex')
}

/** A new random token secret: 40 URL-safe characters (240 bits). */
export function generateTokenSecret(): string {
  return randomBytes(30).toString('base64url')
}

/**
 * An API token, like Sanctum's `PersonalAccessToken`. Only the SHA-256 of the secret is
 * stored, so a database leak gives nobody a working token. Create one with
 * `user.createToken('name', ['abilities'])`.
 */
export class PersonalAccessToken extends Model {
  static table = 'personal_access_tokens'
  static fillable: readonly string[] = ['name', 'token', 'abilities', 'expires_at']
  static hidden: readonly string[] = ['token']
  static casts = {
    abilities: 'json',
    last_used_at: 'datetime',
    expires_at: 'datetime',
  } as const

  declare id: number
  declare tokenable_type: string
  declare tokenable_id: number | string
  declare name: string
  declare token: string
  declare abilities: string[] | null
  declare last_used_at: Temporal.Instant | null
  declare expires_at: Temporal.Instant | null
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  /**
   * The token for a plain-text value from an `Authorization: Bearer` header, `id|secret` as
   * `createToken()` returns it. The token is found by id and its secret's hash compared in
   * constant time.
   */
  static async findToken(plain: string): Promise<PersonalAccessToken | undefined> {
    const separator = plain.indexOf('|')
    if (separator === -1) return undefined
    const id = plain.slice(0, separator)
    if (!/^\d{1,19}$/.test(id)) return undefined
    const token = await PersonalAccessToken.find(id)
    if (token === undefined) return undefined
    const expected = Buffer.from(String(token.token))
    const given = Buffer.from(hashToken(plain.slice(separator + 1)))
    return expected.length === given.length && timingSafeEqual(expected, given) ? token : undefined
  }

  /** True when the token has the ability (or `*`). */
  can(ability: string): boolean {
    const abilities = this.abilities ?? []
    return abilities.includes('*') || abilities.includes(ability)
  }

  /** True when the token lacks the ability. */
  cant(ability: string): boolean {
    return !this.can(ability)
  }

  /** True once `expires_at` has passed. */
  isExpired(now: number = Date.now()): boolean {
    return this.expires_at !== null && this.expires_at.epochMilliseconds <= now
  }
}

/** What `createToken()` returns: the stored token and the plain text, shown once. */
export interface NewAccessToken {
  accessToken: PersonalAccessToken
  /** `id|secret`: give it to the client now; it cannot be read back. */
  plainTextToken: string
}

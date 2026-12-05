/** The user a provider returned, like Laravel Socialite's `User`. */
export class SocialiteUser {
  /** The user's id at the provider. Store it to find the user next time. */
  readonly id: string
  readonly nickname: string | undefined
  readonly name: string | undefined
  /** The email, when the provider shared one (GitHub: the primary verified email). */
  readonly email: string | undefined
  /** True when the provider says the email is verified. */
  readonly emailVerified: boolean
  readonly avatar: string | undefined
  /** The access token, to call the provider's API for the user. Keep it secret. */
  readonly token: string
  readonly refreshToken: string | undefined
  /** Seconds until the access token expires. */
  readonly expiresIn: number | undefined
  /** The scopes the user granted. */
  readonly approvedScopes: readonly string[]
  /** Everything the provider returned about the user. */
  readonly raw: Readonly<Record<string, unknown>>

  constructor(fields: {
    id: string
    nickname?: string | undefined
    name?: string | undefined
    email?: string | undefined
    emailVerified?: boolean
    avatar?: string | undefined
    token: string
    refreshToken?: string | undefined
    expiresIn?: number | undefined
    approvedScopes?: readonly string[]
    raw: Record<string, unknown>
  }) {
    this.id = fields.id
    this.nickname = fields.nickname
    this.name = fields.name
    this.email = fields.email
    this.emailVerified = fields.emailVerified ?? false
    this.avatar = fields.avatar
    this.token = fields.token
    this.refreshToken = fields.refreshToken
    this.expiresIn = fields.expiresIn
    this.approvedScopes = fields.approvedScopes ?? []
    this.raw = fields.raw
  }

  getId(): string {
    return this.id
  }

  getNickname(): string | undefined {
    return this.nickname
  }

  getName(): string | undefined {
    return this.name
  }

  getEmail(): string | undefined {
    return this.email
  }

  getAvatar(): string | undefined {
    return this.avatar
  }

  /** Everything except the tokens, for logs and JSON. */
  toJSON(): Record<string, unknown> {
    return {
      id: this.id,
      nickname: this.nickname,
      name: this.name,
      email: this.email,
      emailVerified: this.emailVerified,
      avatar: this.avatar,
    }
  }
}

/** A string field of a JSON object, or `undefined`. */
export function stringField(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === 'string' && value !== '' ? value : undefined
}

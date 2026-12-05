import { Authenticatable } from '@amphion/auth'
import UserFactory from '#database/factories/UserFactory.ts'

/**
 * A user who can log in. Authenticatable adds the session login, "remember me", password resets,
 * email verification and API tokens, and hides `password` and `remember_token` from JSON.
 */
export default class User extends Authenticatable {
  /** The attributes that may be mass assigned. */
  static fillable = ['name', 'email', 'password']
  /** `hashed` hashes the password when the user is saved. */
  static casts = { password: 'hashed', email_verified_at: 'datetime' } as const

  declare id: number
  declare name: string
  declare email: string
  declare password: string
  declare remember_token: string | null
  declare email_verified_at: Temporal.Instant | null
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  /** The model's factory: User.factory().create(). */
  static newFactory(): UserFactory {
    return UserFactory.new()
  }
}

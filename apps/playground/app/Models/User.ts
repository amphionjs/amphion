import { hasMany, Model } from '@amphion/orm'
import Post from '#app/Models/Post.ts'
import UserFactory from '#database/factories/UserFactory.ts'

export default class User extends Model {
  /** The attributes that may be mass assigned. */
  static fillable = ['name', 'email']

  declare id: number
  declare name: string
  declare email: string
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  posts() {
    return hasMany(this, Post)
  }

  /** The model's factory: User.factory().create(). */
  static newFactory(): UserFactory {
    return UserFactory.new()
  }
}

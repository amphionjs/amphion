import { belongsTo, hasMany, Model, type ModelQueryBuilder } from '@amphion/orm'
import Comment from '#app/Models/Comment.ts'
import User from '#app/Models/User.ts'
import PostFactory from '#database/factories/PostFactory.ts'

export default class Post extends Model {
  /** The attributes that may be mass assigned. */
  static fillable = ['title', 'body', 'published', 'user_id']
  static casts = { published: 'boolean' } as const
  static scopes = {
    /** Post.query().published() */
    published: (query: ModelQueryBuilder<Post>) => query.where('published', true),
  }

  declare id: number
  declare user_id: number | null
  declare title: string
  declare body: string
  declare published: boolean
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  author() {
    return belongsTo(this, User, 'user_id')
  }

  comments() {
    return hasMany(this, Comment)
  }

  /** The model's factory: Post.factory().create(). */
  static newFactory(): PostFactory {
    return PostFactory.new()
  }
}

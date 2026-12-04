import { belongsTo, Model } from '@amphion/orm'
import Post from '#app/Models/Post.ts'
import CommentFactory from '#database/factories/CommentFactory.ts'

export default class Comment extends Model {
  /** The attributes that may be mass assigned. */
  static fillable = ['body', 'post_id']

  declare id: number
  declare post_id: number
  declare body: string
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  post() {
    return belongsTo(this, Post)
  }

  /** The model's factory: Comment.factory().create(). */
  static newFactory(): CommentFactory {
    return CommentFactory.new()
  }
}

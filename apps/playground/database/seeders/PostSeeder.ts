import { Seeder } from '@amphion/database'
import User from '#app/Models/User.ts'
import CommentFactory from '#database/factories/CommentFactory.ts'
import PostFactory from '#database/factories/PostFactory.ts'

export default class PostSeeder extends Seeder {
  /** Seed the database: three authors with two posts each, and two comments per post. */
  async run() {
    await User.factory()
      .count(3)
      .has(PostFactory.new().count(2).has(CommentFactory.new().count(2)))
      .create()
  }
}

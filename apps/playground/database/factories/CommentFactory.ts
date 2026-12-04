import { Factory } from '@amphion/orm'
import Comment from '#app/Models/Comment.ts'

export default class CommentFactory extends Factory<Comment> {
  model = Comment

  /** The model's default attributes. */
  definition() {
    return {
      body: this.faker.lorem.sentence(),
    }
  }
}

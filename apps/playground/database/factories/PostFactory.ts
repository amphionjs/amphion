import { Factory } from '@amphion/orm'
import Post from '#app/Models/Post.ts'

export default class PostFactory extends Factory<Post> {
  model = Post

  /** The model's default attributes. */
  definition() {
    return {
      title: this.faker.lorem.sentence({ min: 3, max: 8 }),
      body: this.faker.lorem.paragraphs(2),
      published: this.faker.datatype.boolean(),
    }
  }

  /** A published post: PostFactory.new().published() */
  published() {
    return this.state({ published: true })
  }
}

import { Factory } from '@amphion/orm'
import User from '#app/Models/User.ts'

export default class UserFactory extends Factory<User> {
  model = User

  /** The model's default attributes. */
  definition() {
    return {
      name: this.faker.person.fullName(),
      email: this.faker.internet.email().toLowerCase(),
    }
  }
}

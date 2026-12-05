import { Factory } from '@amphion/orm'
import User from '#app/Models/User.ts'

export default class UserFactory extends Factory<User> {
  model = User

  /** The model's default attributes. Every user's password is "password". */
  definition() {
    return {
      name: this.faker.person.fullName(),
      email: this.faker.internet.email().toLowerCase(),
      password: 'password',
    }
  }
}

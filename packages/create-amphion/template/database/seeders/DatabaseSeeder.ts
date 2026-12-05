import { Seeder } from '@amphion/database'
import User from '#app/Models/User.ts'

export default class DatabaseSeeder extends Seeder {
  /** Seed the database: node lyre.ts db:seed */
  async run(): Promise<void> {
    // Safe to run again: the test user is created once.
    if ((await User.query().where('email', 'test@example.com').first()) === undefined) {
      await User.factory().create({ name: 'Test User', email: 'test@example.com' })
    }
  }
}

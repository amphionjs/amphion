import { Seeder } from '@amphion/database'
import PostSeeder from '#database/seeders/PostSeeder.ts'

export default class DatabaseSeeder extends Seeder {
  /** Seed the database: node lyre.ts db:seed */
  async run() {
    await this.call([PostSeeder])
  }
}

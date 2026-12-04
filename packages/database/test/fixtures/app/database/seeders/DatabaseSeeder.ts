import { Seeder } from '../../../../../src/index.ts'
import UserSeeder from './UserSeeder.ts'

export default class DatabaseSeeder extends Seeder {
  async run(): Promise<void> {
    await this.call([UserSeeder])
  }
}

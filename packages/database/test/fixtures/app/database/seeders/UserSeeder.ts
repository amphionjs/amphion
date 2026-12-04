import { DB, Seeder } from '../../../../../src/index.ts'

export default class UserSeeder extends Seeder {
  async run(): Promise<void> {
    await DB.table('users').insert([
      { name: 'Ada', email: 'ada@example.com' },
      { name: 'Bob', email: 'bob@example.com' },
    ])
  }
}

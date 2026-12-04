import { Migration, Schema } from '../../../../../src/index.ts'

export default class extends Migration {
  async up(): Promise<void> {
    await Schema.table('users', (table) => {
      table.integer('votes').default(0)
      table.index('name')
    })
  }

  async down(): Promise<void> {
    await Schema.table('users', (table) => {
      table.dropIndex(['name'])
      table.dropColumn('votes')
    })
  }
}

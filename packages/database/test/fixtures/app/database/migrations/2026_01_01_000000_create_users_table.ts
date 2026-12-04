import { Migration, Schema } from '../../../../../src/index.ts'

export default class extends Migration {
  async up(): Promise<void> {
    await Schema.create('users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.timestamps()
    })
  }

  async down(): Promise<void> {
    await Schema.dropIfExists('users')
  }
}

import { Migration, Schema } from '../../../../../src/index.ts'

export default class extends Migration {
  async up(): Promise<void> {
    await Schema.create('posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained().cascadeOnDelete()
      table.string('title')
      table.text('body').nullable()
      table.softDeletes()
      table.timestamps()
    })
  }

  async down(): Promise<void> {
    await Schema.dropIfExists('posts')
  }
}

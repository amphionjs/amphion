import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('comments', (table) => {
      table.id()
      table.foreignId('post_id').constrained().cascadeOnDelete()
      table.string('body')
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('comments')
  }
}

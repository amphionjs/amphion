import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('posts', (table) => {
      table.id()
      table.foreignId('user_id').nullable().constrained().nullOnDelete()
      table.string('title')
      table.text('body')
      table.boolean('published').default(false)
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('posts')
  }
}

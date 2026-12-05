import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('sessions', (table) => {
      table.string('id').primary()
      table.foreignId('user_id').nullable().index()
      table.string('ip_address', 45).nullable()
      table.text('user_agent').nullable()
      table.longText('payload')
      table.integer('last_activity').index()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('sessions')
  }
}

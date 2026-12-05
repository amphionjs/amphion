import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('personal_access_tokens', (table) => {
      table.id()
      table.morphs('tokenable')
      table.text('name')
      table.string('token', 64).unique()
      table.text('abilities').nullable()
      table.timestamp('last_used_at').nullable()
      table.timestamp('expires_at').nullable().index()
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('personal_access_tokens')
  }
}

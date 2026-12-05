import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('passkeys', (table) => {
      table.id()
      // The owner's model and id (`user.passkeys()`), like API tokens' `tokenable`.
      table.morphs('owner')
      table.string('name')
      table.string('credential_id').unique()
      table.text('public_key')
      table.bigInteger('counter').default(0)
      table.text('transports').nullable()
      table.boolean('backed_up').default(false)
      table.timestamp('last_used_at').nullable()
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('passkeys')
  }
}

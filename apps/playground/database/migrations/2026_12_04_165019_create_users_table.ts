import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.timestamp('email_verified_at').nullable()
      table.string('password')
      table.rememberToken()
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('users')
  }
}

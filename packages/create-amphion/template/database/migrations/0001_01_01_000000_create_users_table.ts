import { Migration, Schema } from '@amphion/database'

// The users, the password reset tokens and the sessions, as in Laravel 11.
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

    await Schema.create('password_reset_tokens', (table) => {
      table.string('email').primary()
      table.string('token')
      table.timestamp('created_at').nullable()
    })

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
    await Schema.dropIfExists('password_reset_tokens')
    await Schema.dropIfExists('users')
  }
}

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
      // Two-factor authentication: the secret (encrypted), the recovery codes (hashed).
      table.text('two_factor_secret').nullable()
      table.text('two_factor_recovery_codes').nullable()
      table.timestamp('two_factor_confirmed_at').nullable()
      // The GitHub account the user logs in with, if any.
      table.string('github_id').nullable().unique()
      table.timestamps()
    })

    await Schema.create('password_reset_tokens', (table) => {
      table.string('email').primary()
      table.string('token')
      table.timestamp('created_at').nullable()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('password_reset_tokens')
    await Schema.dropIfExists('users')
  }
}

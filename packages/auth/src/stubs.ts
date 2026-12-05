// The stubs of the auth generators. `node lyre.ts stub:publish` copies them to the app's
// `stubs/` folder, where they take precedence.

/** Sanctum's personal_access_tokens table. `token` holds a SHA-256 hex digest. */
const personalAccessTokensTable = `import { Migration, Schema } from '@amphion/database'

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
`

export const AUTH_STUBS: Readonly<Record<string, string>> = {
  'migration.personal-access-tokens': personalAccessTokensTable,
}

// The stubs of the session generators. `node lyre.ts stub:publish` copies them to the app's
// `stubs/` folder, where they take precedence.

/** Laravel's sessions table. */
const sessionTable = `import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('{{ table }}', (table) => {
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
    await Schema.dropIfExists('{{ table }}')
  }
}
`

export const SESSION_STUBS: Readonly<Record<string, string>> = {
  'migration.session-table': sessionTable,
}

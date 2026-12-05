// The stubs of the database generators. `node lyre.ts stub:publish` copies them to the app's
// `stubs/` folder, where they take precedence.

const migrationCreate = `import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('{{ table }}', (table) => {
      table.id()
      table.timestamps()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('{{ table }}')
  }
}
`

const migrationUpdate = `import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.table('{{ table }}', (table) => {
      //
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.table('{{ table }}', (table) => {
      //
    })
  }
}
`

const migration = `import { Migration } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    //
  }

  /** Reverse the migrations. */
  async down() {
    //
  }
}
`

const seeder = `import { Seeder } from '@amphion/database'

export default class {{ className }} extends Seeder {
  /** Seed the database. */
  async run() {
    //
  }
}
`

/** The table of the rate limiter's `database` store. Keys are SHA-256 hex digests. */
const rateLimitTable = `import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  /** Run the migrations. */
  async up() {
    await Schema.create('rate_limits', (table) => {
      table.string('key', 64).primary()
      table.integer('hits')
      table.bigInteger('resets_at').index()
    })
  }

  /** Reverse the migrations. */
  async down() {
    await Schema.dropIfExists('rate_limits')
  }
}
`

/** The database package's stubs, by name. */
export const DATABASE_STUBS: Readonly<Record<string, string>> = {
  'migration.rate-limit-table': rateLimitTable,
  'migration.create': migrationCreate,
  'migration.update': migrationUpdate,
  migration,
  seeder,
}

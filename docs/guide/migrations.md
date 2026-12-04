# Migrations

Migrations are version control for your database schema, as in Laravel. Each one is a file in `database/migrations` with an `up()` method that makes a change and a `down()` method that reverses it.

## Writing migrations

```bash
node lyre.ts make:migration create_flights_table
```

This writes `database/migrations/2026_12_04_093000_create_flights_table.ts`. The table is guessed from the name: `create_flights_table` creates `flights`, and `add_votes_to_users_table` changes `users`. `--create=flights` or `--table=users` sets it.

```ts
// database/migrations/2026_12_04_093000_create_flights_table.ts
import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  async up() {
    await Schema.create('flights', (table) => {
      table.id()
      table.string('name')
      table.string('airline')
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('flights')
  }
}
```

- **Another connection.** Set `connection = 'analytics'` in the class. Its `Schema` and `DB` calls then use that connection.
- **Transactions.** On PostgreSQL and SQLite, each migration runs in a transaction, so a failing one leaves nothing behind. MySQL cannot roll back schema changes. `withinTransaction = false` turns the transaction off.

## Running migrations

```bash
node lyre.ts migrate               # runs the pending migrations as one batch
node lyre.ts migrate --step        # one batch per migration
node lyre.ts migrate --pretend     # prints the SQL without running it
node lyre.ts migrate:status        # every migration and its batch (--json, --pending)
node lyre.ts migrate:rollback      # rolls back the last batch (--step=3, --batch=2)
node lyre.ts migrate:reset         # rolls back every migration
node lyre.ts migrate:refresh       # rolls back every migration, then migrates (--seed)
node lyre.ts migrate:fresh         # drops every table, then migrates (--seed)
node lyre.ts db:wipe               # drops every table (--drop-views)
```

- **Production.** Every command that changes the database asks for confirmation in production. Without a terminal, the answer is no; `--force` skips the question. `--pretend` changes nothing, so it never asks.
- **The migration lock.** While it migrates, `migrate` holds a database lock: PostgreSQL's advisory lock, or MySQL's `GET_LOCK`. Two deploys running at once take turns, instead of running the same migration twice. SQLite allows one writer at a time anyway.
- **JSON output.** With `--json`, each command prints one JSON document, such as `{ "migrations": [{ "name": "...", "time": 4.2 }] }`.
- **The migrations table.** It records which migrations ran, in which batch. It is created on the first `migrate`, or by `migrate:install`.

## Tables

```ts
import { Schema } from '@amphion/database'

await Schema.create('users', (table) => {
  table.id()
  table.string('email').unique()
  table.timestamps()
})
await Schema.table('users', (table) => {
  table.integer('votes').default(0)
})
await Schema.rename('users', 'members')
await Schema.drop('members')
await Schema.dropIfExists('members')

await Schema.hasTable('users')
await Schema.hasColumn('users', 'email')
await Schema.hasColumns('users', ['email', 'votes'])
await Schema.getColumnListing('users')
await Schema.connection('sqlite').create('settings', (table) => table.id())
```

## Columns

| Method | Column |
| --- | --- |
| `id()` | auto-incrementing `bigint` primary key `id` |
| `increments('id')`, `bigIncrements('id')` | auto-incrementing primary keys |
| `foreignId('user_id')` | unsigned `bigint`, for a foreign key (see below) |
| `foreignUuid('user_id')`, `foreignUlid('user_id')` | UUID / ULID foreign keys |
| `string('name', 100)`, `char('code', 4)` | `varchar` (default length 255) / `char` |
| `text('body')`, `mediumText`, `longText` | text |
| `integer`, `tinyInteger`, `smallInteger`, `mediumInteger`, `bigInteger` | integers; `unsignedInteger` and the others for unsigned |
| `boolean('active')` | boolean (`tinyint(1)` on MySQL) |
| `decimal('price', 8, 2)`, `float('ratio')`, `double('ratio')` | numbers; drivers return decimals as strings |
| `date('birthday')`, `time('starts_at')`, `year('vintage')` | date and time parts |
| `dateTime('at', 3)`, `timestamp('at')`, `dateTimeTz`, `timestampTz` | timestamps, with an optional precision |
| `timestamps()`, `timestampsTz()` | nullable `created_at` and `updated_at` |
| `softDeletes()` | nullable `deleted_at`, for [soft deletes](./eloquent#soft-deleting) |
| `json('options')`, `jsonb('options')` | JSON (`jsonb` on PostgreSQL) |
| `uuid('id')`, `ulid('id')` | UUID / ULID |
| `enum('level', ['easy', 'hard'])` | an enum (a check constraint on PostgreSQL and SQLite) |
| `binary('photo')` | binary data |
| `rememberToken()` | nullable `remember_token` |
| `morphs('taggable')`, `nullableMorphs`, `uuidMorphs` | `taggable_type` and `taggable_id`, with an index |

### Column modifiers

```ts
import { DB, Schema } from '@amphion/database'

await Schema.table('users', (table) => {
  table.string('email').nullable().unique()
  table.integer('votes').unsigned().default(0).comment('Up votes')
  table.timestamp('verified_at').useCurrent()
  table.string('nickname').after('name') // MySQL
  table.json('meta').default(DB.raw("'{}'"))
})
```

Columns are `not null` unless `nullable()`. Also: `primary()`, `index()`, `first()` (MySQL) and `useCurrentOnUpdate()` (MySQL).

### Changing, renaming and dropping columns

```ts
import { Schema } from '@amphion/database'

await Schema.table('users', (table) => {
  table.string('name', 50).nullable().change()
  table.renameColumn('from', 'to')
  table.dropColumn('votes', 'avatar')
  table.dropTimestamps()
  table.dropSoftDeletes()
})
```

On SQLite, which cannot alter columns, the table is rebuilt with the change and its rows are copied.

## Indexes

```ts
import { Schema } from '@amphion/database'

await Schema.table('users', (table) => {
  table.index(['account_id', 'created_at'])
  table.unique('email', 'users_email_unique')
  table.primary(['id', 'parent_id'])
  table.dropIndex(['account_id', 'created_at'])
  table.dropUnique('users_email_unique')
})
```

Index names follow Laravel's: `users_email_unique`, `users_account_id_created_at_index`.

### Foreign keys

```ts
import { Schema } from '@amphion/database'

await Schema.create('posts', (table) => {
  table.id()
  table.foreignId('user_id').constrained().cascadeOnDelete() // references users.id
  table.foreignId('editor_id').nullable().constrained('users').nullOnDelete()
  table.string('category_code')
  table.foreign('category_code').references('code').on('categories')
})
```

`constrained()` guesses the table from the column (`user_id` → `users`). The actions are `cascadeOnDelete()`, `restrictOnDelete()`, `nullOnDelete()`, `noActionOnDelete()` and `cascadeOnUpdate()`. `dropForeign(['user_id'])` drops a key, and `dropConstrainedForeignId('user_id')` drops the key and the column. `Schema.withoutForeignKeyConstraints(callback)` turns the checks off for a callback.

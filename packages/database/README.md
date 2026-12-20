# @amphion/database

Connections to PostgreSQL, MySQL and SQLite, Laravel's query builder, transactions that follow your code (AsyncLocalStorage), the schema builder, migrations, seeders and pagination.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { DB } from '@amphion/database'

const users = await DB.table('users').where('votes', '>', 100).orderBy('name').get()
await DB.transaction(async () => {
  await DB.table('accounts').where('id', 1).decrement('balance', 100)
  await DB.table('accounts').where('id', 2).increment('balance', 100)
})
```

Read the guide: [database](https://github.com/amphionjs/amphion/blob/master/docs/guide/database.md), [query builder](https://github.com/amphionjs/amphion/blob/master/docs/guide/queries.md), [migrations](https://github.com/amphionjs/amphion/blob/master/docs/guide/migrations.md).

> **Status: alpha (v0.5).** First released in v0.2. v0.5: with `@amphion/translation` installed, the pagination links' labels are translated.

## License

MIT

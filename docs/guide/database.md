# Database: getting started

`@amphion/database` connects your app to PostgreSQL, MySQL (or MariaDB) and SQLite. It gives you Laravel's query builder, transactions, migrations and seeders. The [ORM](./eloquent) is built on it.

SQL is compiled by [Knex](https://knexjs.org), behind Amphion's own API. Every value goes into a query as a parameter binding, and table and column names are quoted.

## Configuration

New apps use SQLite, which needs no server: the file `database/database.sqlite` is created on first use. The settings live in `config/database.ts`:

```ts
// config/database.ts
import { defineDatabaseConfig } from '@amphion/database'
import env from '#bootstrap/env.ts'

export default defineDatabaseConfig({
  default: env.get('DB_CONNECTION'),

  connections: {
    sqlite: { driver: 'sqlite', database: env.get('DB_DATABASE') },
    pgsql: { driver: 'pgsql', url: env.get('DB_URL') },
    mysql: { driver: 'mysql', url: env.get('DB_URL') },
  },
})
```

To use PostgreSQL or MySQL, set two variables in `.env`:

```ini
DB_CONNECTION=pgsql
DB_URL=postgres://user:password@127.0.0.1:5432/my_app
```

A connection takes a `url`, or `host`, `port`, `database`, `username` and `password`, plus:
- `pool`: `{ min, max, acquireTimeout }`. The default is `{ min: 0, max: 10 }`. SQLite always uses one connection.
- `ssl`: `true`, or the driver's TLS options (`{ rejectUnauthorized: true, ca }`).
- `schema` (PostgreSQL): the `search_path`.
- `charset` (MySQL): the default is `utf8mb4`.
- `foreignKeyConstraints` (SQLite): on by default, as in Laravel.

`DatabaseServiceProvider` must be in `bootstrap/providers.ts`; new apps have it. It closes the connection pools when the app shuts down.

### Dates and times

Amphion stores dates in UTC, as `YYYY-MM-DD HH:MM:SS`. PostgreSQL and MySQL sessions run in UTC, and dates come back as text, so every driver returns the same values. The [ORM](./eloquent-mutators#dates) turns them into `Temporal` values.

### Read and write connections

Selects can go to read replicas while everything else uses the primary:

```ts
// config/database.ts
import { defineDatabaseConfig } from '@amphion/database'

export default defineDatabaseConfig({
  default: 'pgsql',
  connections: {
    pgsql: {
      driver: 'pgsql',
      database: 'app',
      username: 'app',
      read: { host: '10.0.0.2' },
      write: { host: '10.0.0.1' },
      sticky: true,
    },
  },
})
```

With `sticky`, the reads that follow a write in the same request use the write connection. The user then sees what they just saved. Queries inside a transaction always use the write connection, and `query.useWriteConnection()` forces it for one query.

## Running SQL queries

The `DB` facade runs raw SQL. Values go in the bindings, never in the SQL text:

```ts
import { DB } from '@amphion/database'

const users = await DB.select('select * from users where active = ?', [true])
const user = await DB.selectOne('select * from users where id = ?', [1])
const count = await DB.scalar('select count(*) from users')

await DB.insert('insert into users (name, email) values (?, ?)', ['Ada', 'ada@example.com'])
const affected = await DB.update('update users set votes = 100 where name = ?', ['Ada'])
const deleted = await DB.delete('delete from users where active = ?', [false])
await DB.statement('drop table if exists temp_imports')
```

For most queries, the [query builder](./queries) is shorter and safer.

### Several connections

`DB.connection(name)` uses another connection from `config/database.ts`:

```ts
import { DB } from '@amphion/database'

const visits = await DB.connection('analytics').table('visits').count()
```

## Transactions

`DB.transaction()` runs a callback in a transaction. It commits when the callback returns, and rolls back when it throws:

```ts
import { DB } from '@amphion/database'

await DB.transaction(async () => {
  await DB.table('accounts').where('id', 1).decrement('balance', 100)
  await DB.table('accounts').where('id', 2).increment('balance', 100)
})
```

Every query inside the callback joins the transaction on its own, including queries in other functions, models and services it calls. There is no transaction object to pass around, so no query can miss it by accident. This works through `AsyncLocalStorage`.

- **Deadlocks.** The second argument retries the whole callback after a deadlock or a serialization failure: `DB.transaction(callback, 3)`.
- **Nesting.** A transaction inside another becomes a savepoint. When the inner one fails, only its changes roll back.
- **After commit.** `DB.afterCommit(callback)` runs the callback once the outermost transaction commits, and never if it rolls back. Outside a transaction it runs right away. Use it to send emails or queue jobs only for data that was saved.

```ts
import { DB } from '@amphion/database'

await DB.transaction(async () => {
  await DB.table('orders').insert({ id: 1, total: 99 })
  await DB.afterCommit(() => console.log('order 1 saved'))
})
```

::: info Different from Laravel
Laravel also has `DB::beginTransaction()`, `commit()` and `rollBack()`. Amphion has only the callback form, because a transaction is attached to the code that runs inside the callback.
:::

## Listening for queries

`DB.listen()` calls a function after every query, with the SQL, the bindings and the time in milliseconds:

```ts
import { DB } from '@amphion/database'

DB.listen((query) => {
  if (query.time > 100) console.error(`Slow query (${query.time} ms): ${query.sql}`)
})
```

`DB.enableQueryLog()` keeps every query in memory, and `DB.getQueryLog()` returns them. Use it in development and tests only.

Bindings can hold personal data, so log them with care.

## Errors

A failed query throws a `QueryException` (`E_QUERY`). It holds the driver's error, the SQL and the connection's name. Amphion adds the SQL with its placeholders, never the binding values, because they may hold passwords or personal data. `cause` keeps the driver's original error.

The driver's own message can still quote a value: MySQL reports `Duplicate entry 'ada@example.com'`. Like every 500 error, it is never shown to clients in production.

A query that breaks a unique index throws `UniqueConstraintViolationException` (`E_UNIQUE_VIOLATION`), so you can catch duplicates on their own:

```ts
import { DB, UniqueConstraintViolationException } from '@amphion/database'

try {
  await DB.table('users').insert({ name: 'Ada', email: 'ada@example.com' })
} catch (error) {
  if (!(error instanceof UniqueConstraintViolationException)) throw error
  // the email is taken
}
```

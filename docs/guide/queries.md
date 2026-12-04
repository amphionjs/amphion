# Query builder

`DB.table()` starts a query, like Laravel's query builder. Each method adds to the query and returns it; the methods that run it return promises:

```ts
import { DB } from '@amphion/database'

const users = await DB.table('users')
  .where('votes', '>', 100)
  .orWhere((query) => query.where('name', 'John').whereNull('deleted_at'))
  .orderBy('name')
  .get()
```

Values always go into the SQL as bindings, and table and column names are quoted. Only `DB.raw()` and the `*Raw` methods put SQL into the query as written: never build their SQL from user input.

## Retrieving results

```ts
import { DB } from '@amphion/database'

const users = await DB.table('users').get() // a Collection of rows
const user = await DB.table('users').where('name', 'John').first() // a row or undefined
const found = await DB.table('users').find(3) // by id
const email = await DB.table('users').where('name', 'John').value('email')
const titles = await DB.table('posts').pluck('title') // a Collection of values
const byId = await DB.table('posts').pluck('title', 'id') // { 1: 'Hello', 2: 'World' }
const only = await DB.table('users').where('email', 'ada@example.com').sole() // exactly one
```

- `firstOrFail()` throws `RecordNotFoundException` (`E_RECORD_NOT_FOUND`), a 404 when it reaches the HTTP layer.
- `sole()` throws when no row matches, and `MultipleRecordsFoundException` when several do.

### Large results

```ts
import { DB } from '@amphion/database'

// Chunks of 100 rows. Return false to stop.
await DB.table('users').orderBy('id').chunk(100, async (users) => {
  for (const user of users) console.log(user.email)
})

// Safe while you update the rows you filter on: pages by id.
await DB.table('users').where('active', false).chunkById(100, async (users) => {
  await DB.table('users').whereIn('id', users.pluck('id').all()).update({ active: true })
})

// One row at a time, holding only one chunk in memory.
for await (const user of DB.table('users').cursor()) {
  console.log(user.email)
}
```

`chunk()` and `lazy()` need an `orderBy()`, so every chunk sees the rows in the same order.

::: info Different from Laravel
Laravel's `cursor()` streams rows from the database driver. Amphion's `cursor()` loads chunks of 1,000 rows, by `id` (or by the query's own order), and yields them one by one. The memory use is similar, and it works the same on every driver.
:::

### Aggregates

```ts
import { DB } from '@amphion/database'

const count = await DB.table('users').count()
const price = await DB.table('orders').max('price')
const average = await DB.table('orders').where('finalized', true).avg('price')
const total = await DB.table('orders').sum('price')
const exists = await DB.table('orders').where('finalized', true).exists()
```

`count()` and `sum()` return numbers, `avg()` a number or `null`, and `min()` / `max()` the value as the driver returns it.

## Select

```ts
import { DB } from '@amphion/database'

const users = await DB.table('users').select('name', 'email as user_email').get()
const unique = await DB.table('users').distinct().select('country').get()
const totals = await DB.table('orders')
  .select('department')
  .selectRaw('sum(price) as total_sales')
  .groupBy('department')
  .havingRaw('sum(price) > ?', [2500])
  .get()
```

`addSelect()` adds to the columns, and `selectSub(query, 'alias')` selects a subquery.

## Where clauses

```ts
import { DB } from '@amphion/database'

DB.table('users').where('votes', 100) // =
DB.table('users').where('votes', '>=', 100)
DB.table('users').where({ status: 'active', subscribed: true }) // every pair must match
DB.table('users').where('votes', '>', 100).orWhere('name', 'John')
DB.table('users').where('votes', '>', 100).orWhere((query) => {
  query.where('name', 'Abigail').where('votes', '>', 50)
}) // ... or (name = ? and votes > ?)
DB.table('users').whereNot((query) => query.where('clearance', 'top-secret'))
```

A `null` value compares with `is null`: `where('deleted_at', null)`.

The operators are `=`, `<`, `>`, `<=`, `>=`, `<>`, `!=`, `like`, `not like`, `ilike`, `not ilike` and the bitwise ones. Any other operator throws `E_INVALID_QUERY`, so an operator taken from user input cannot inject SQL.

The other where methods, each with an `or` form (`orWhereIn`, `orWhereNull`...):

| Method | SQL |
| --- | --- |
| `whereIn('id', [1, 2, 3])`, `whereNotIn` | `id in (?, ?, ?)`. An empty list matches nothing. A subquery is allowed. |
| `whereNull('updated_at')`, `whereNotNull` | `updated_at is null` |
| `whereBetween('votes', [1, 100])`, `whereNotBetween` | `votes between ? and ?` |
| `whereColumn('updated_at', '>', 'created_at')` | compares two columns |
| `whereLike('name', 'Jo%')`, `whereNotLike` | case-insensitive by default (`ilike` on PostgreSQL); pass `true` for case-sensitive |
| `whereDate('created_at', '2026-12-04')` | the date part; also `whereYear`, `whereMonth`, `whereDay`, `whereTime` |
| `whereExists((query) => ...)`, `whereNotExists` | `exists (subquery)` |
| `whereRaw('price > ?', [100])` | raw SQL with bindings |

```ts
import { DB } from '@amphion/database'

const active = await DB.table('users')
  .whereExists((query) => query.from('orders').whereColumn('orders.user_id', 'users.id'))
  .get()
```

## Ordering, grouping, limits

```ts
import { DB } from '@amphion/database'

DB.table('users').orderBy('name', 'desc')
DB.table('users').latest() // order by created_at desc; oldest() for asc
DB.table('users').inRandomOrder()
DB.table('users').reorder('email') // drops the earlier orders
DB.table('users').groupBy('account_id').having('account_id', '>', 100)
DB.table('users').offset(10).limit(5) // skip() and take() are aliases
DB.table('users').forPage(3, 15) // page 3, 15 per page
```

`orderBy()` accepts only `asc` and `desc` as the direction (`E_INVALID_QUERY` otherwise), so a direction taken from the query string is safe.

## Joins and unions

```ts
import { DB } from '@amphion/database'

const rows = await DB.table('users')
  .join('contacts', 'users.id', '=', 'contacts.user_id')
  .leftJoin('posts', 'users.id', '=', 'posts.user_id')
  .select('users.*', 'contacts.phone')
  .get()

// Several conditions, or a condition on a value:
DB.table('users').join('contacts', (join) => {
  join.on('users.id', '=', 'contacts.user_id').where('contacts.user_id', '>', 5)
})

const first = DB.table('users').whereNull('first_name')
const everyone = await DB.table('users').whereNull('last_name').union(first).get()
```

`rightJoin()`, `crossJoin()` and `unionAll()` work the same way.

## Conditional clauses

```ts
import { DB } from '@amphion/database'

const role = 'admin' as string | undefined
const users = await DB.table('users')
  .when(role, (query, value) => query.where('role_id', value))
  .get()
```

`unless()` is the opposite, and `tap(callback)` passes the query to a function.

## Insert, update, delete

```ts
import { DB } from '@amphion/database'

await DB.table('users').insert({ email: 'kayla@example.com', votes: 0 })
await DB.table('users').insert([{ email: 'a@example.com' }, { email: 'b@example.com' }])
const id = await DB.table('users').insertGetId({ email: 'john@example.com' })
await DB.table('users').insertOrIgnore({ id: 1, email: 'sisko@example.com' }) // skips duplicates

const affected = await DB.table('users').where('id', 1).update({ votes: 1 })
await DB.table('users').where('id', 1).increment('votes', 5)
await DB.table('users').where('id', 1).decrement('votes', 1, { updated_at: new Date() })
await DB.table('users').updateOrInsert({ email: 'john@example.com' }, { votes: 2 })

await DB.table('users').where('votes', '>', 100).delete()
await DB.table('users').truncate()
```

- Objects and arrays in values are stored as JSON.
- `Date` and `Temporal.Instant` values are stored as UTC timestamps.
- `update()` and `delete()` return the number of rows.

`upsert()` inserts rows, or updates them when a row with the same `uniqueBy` columns exists:

```ts
import { DB } from '@amphion/database'

await DB.table('flights').upsert(
  [
    { departure: 'Oakland', destination: 'San Diego', price: 99 },
    { departure: 'Chicago', destination: 'New York', price: 150 },
  ],
  ['departure', 'destination'],
  ['price'],
)
```

MySQL decides by the table's unique indexes and ignores `uniqueBy`, as in Laravel.

## Locking

`lockForUpdate()` and `sharedLock()` add `for update` and `for share`. Use them inside a [transaction](./database#transactions). SQLite locks the whole database instead, so they do nothing there.

## Debugging

```ts
import { DB } from '@amphion/database'

const query = DB.table('users').where('votes', '>', 100)
query.toSql() // select * from "users" where "votes" > ?
query.getBindings() // [100]
query.toRawSql() // the SQL with the values filled in: for reading, never for running
query.dump() // prints the SQL and bindings, and returns the query
```

::: info Different from Laravel
There is no `dd()`: stopping the process would stop a Node server for every user. Use `dump()`.
:::

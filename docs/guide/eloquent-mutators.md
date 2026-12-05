# Casts, accessors and mutators

## Attribute casting

`static casts` turns database values into the types your code uses, and back:

```ts
// app/Models/User.ts
import { Model } from '@amphion/orm'

export default class User extends Model {
  static fillable = ['is_admin', 'options', 'birthday', 'paid_at', 'secret']
  static casts = {
    is_admin: 'boolean',
    options: 'json',
    birthday: 'date',
    paid_at: 'datetime',
    secret: 'encrypted',
  } as const

  declare id: number
  declare is_admin: boolean
  declare options: Record<string, unknown> | null
  declare birthday: Temporal.PlainDate | null
  declare paid_at: Temporal.Instant | null
  declare secret: string | null
}
```

| Cast | The model holds | The database stores |
| --- | --- | --- |
| `int`, `integer`, `float`, `double`, `real` | a number | the number |
| `decimal:2` | a string with 2 decimals (`'9.50'`) | the number |
| `string` | a string | the string |
| `bool`, `boolean` | `true` / `false` (from `1`, `'1'`, `'t'`...) | a boolean (1/0 on MySQL and SQLite) |
| `json`, `array`, `object` | the parsed value | JSON text |
| `collection` | a [Collection](./collections) | JSON text |
| `date` | a `Temporal.PlainDate` | `2026-12-04` |
| `datetime`, `immutable_datetime`, `timestamp` | a `Temporal.Instant` | `2026-12-04 09:30:00` in UTC |
| `encrypted` | the plain string | the string encrypted with `APP_KEY` (AES-256-GCM) |
| `encrypted:json`, `encrypted:array`, `encrypted:object`, `encrypted:collection` | the plain value | the JSON encrypted |
| `hashed` | what you assigned, then the hash once saved | a password hash ([hashing](./hashing#the-hashed-cast)) |

- **Primary keys and timestamps.** An incrementing primary key is cast to `int`, and `created_at`, `updated_at` and `deleted_at` to `datetime`, without being listed.
- **Assignment.** It casts too: `user.is_admin = 1` holds `true`, and `post.published_at = '2026-12-04T09:30:00Z'` holds an Instant.
- **Changes inside values.** A change inside a JSON value marks the attribute dirty. Encrypted attributes are compared by their plain value, so reading one never makes it dirty.

### Dates

Dates are [Temporal](https://tc39.es/proposal-temporal/docs/) values. Temporal is built into Node 26. On Node 24, Amphion loads the `temporal-polyfill` package.

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
user.paid_at?.toString() // '2026-12-04T09:30:00Z'
user.paid_at?.toZonedDateTimeISO('Europe/London').hour
user.paid_at = Temporal.Now.instant().add({ hours: 24 })
user.birthday = Temporal.PlainDate.from('1990-05-15')
await user.save()
```

A `Date` is accepted wherever an Instant is. In JSON, dates are ISO 8601 strings (`2026-12-04T09:30:00Z`).

::: info Different from Laravel
Laravel uses Carbon. Temporal is the JavaScript standard for dates and time zones, with immutable values. `Temporal.Now.instant()` is `now()`, and `.add({ days: 3 })` is `addDays(3)`.
:::

### Custom casts

A custom cast has a `get` (database value → model value) and a `set` (model value → database value):

```ts
// app/Models/Product.ts
import { type CastsAttributes, Model } from '@amphion/orm'

class Cents implements CastsAttributes<number, number> {
  get(value: unknown) {
    return Number(value) / 100
  }
  set(value: number) {
    return Math.round(value * 100)
  }
}

export default class Product extends Model {
  static casts = { price: Cents }
  declare id: number
  declare price: number
}
```

Cast classes are built once; a cast object (`new Cents()`) is used as given.

## Accessors and mutators

Accessors and mutators are ordinary getters and setters on the model:

```ts
// app/Models/User.ts
import { Model } from '@amphion/orm'

export default class User extends Model {
  static fillable = ['first_name', 'last_name', 'email']
  static appends = ['full_name'] // include the accessor in JSON

  declare id: number
  declare first_name: string
  declare last_name: string

  /** An accessor: user.full_name */
  get full_name() {
    return `${this.first_name} ${this.last_name}`
  }

  /** A mutator: user.email = 'ADA@Example.com' stores it lower-cased. */
  set email(value: string) {
    this.setAttribute('email', value.toLowerCase())
  }

  get email(): string {
    return this.getAttribute('email')
  }
}
```

- **The stored value.** Inside them, `getAttribute()` and `setAttribute()` read and write the stored value.
- **Mass assignment.** It uses mutators: `User.create({ email: 'ADA@Example.com' })` stores it lower-cased.
- **Rows from the database.** They are stored as they are, without mutators.

::: info Different from Laravel
Laravel 9 and later define accessors with `Attribute::make()` in a method named after the attribute. Amphion uses getters and setters, which TypeScript types without extra code. An attribute with a getter and a setter is not `declare`d, since the accessors already give its type.
:::

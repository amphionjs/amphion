# Eloquent ORM

`@amphion/orm` is an active-record ORM with Laravel's Eloquent API: each database table has a model class, and each row is an instance of it.

## Defining models

```bash
node lyre.ts make:model Flight           # app/Models/Flight.ts
node lyre.ts make:model Flight -m        # ...and a migration
node lyre.ts make:model Flight -a        # migration, factory, seeder and resource controller
```

`-f` adds a factory, `-s` a seeder, `-c` a controller (`-r` resource, `--api`).

```ts
// app/Models/Flight.ts
import { Model } from '@amphion/orm'

export default class Flight extends Model {
  static fillable = ['name', 'airline', 'price']

  declare id: number
  declare name: string
  declare airline: string
  declare price: number
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null
}
```

Attributes are declared with `declare`. A plain class field (`name: string`) would hide the attribute: `declare` only tells TypeScript the type.

### Conventions

Settings are static fields, as Laravel's are properties. None needs `override`.

| Setting | Default |
| --- | --- |
| `table` | the class name, snake case, plural: `Flight` → `flights`, `AirTrafficController` → `air_traffic_controllers` |
| `primaryKey` | `'id'` |
| `incrementing` / `keyType` | `true` / `'int'`. For UUID keys: `incrementing = false`, `keyType = 'string'` |
| `timestamps` | `true`: `created_at` and `updated_at` are filled in. Rename them with `CREATED_AT` / `UPDATED_AT` |
| `connection` | the default connection |
| `attributes` | default values: `static attributes = { delayed: false }` |
| `perPage` | 15, for `paginate()` |

`OrmServiceProvider` must be in `bootstrap/providers.ts` (new apps have it). It loads `app/Models` at boot, for [polymorphic relations](./eloquent-relationships#polymorphic-relations) and [route model binding](#route-model-binding).

## Retrieving models

```ts
// app/Models/Post.ts
import { Model } from '@amphion/orm'

export default class Post extends Model {
  static fillable = ['title', 'body', 'active', 'votes']
  static casts = { active: 'boolean' } as const

  declare id: number
  declare title: string
  declare body: string
  declare active: boolean
  declare votes: number
}
```

```ts
import Post from '#app/Models/Post.ts'

for (const post of await Post.all()) console.log(post.title)

const posts = await Post.where('active', true).orderBy('title').limit(10).get()
const post = await Post.find(1) // or undefined
const first = await Post.where('active', true).first()
const popular = await Post.firstWhere('votes', 100)
const count = await Post.where('active', true).count()
```

`Post.query()` starts a query with every [query builder](./queries) method, and results come back as models in a [Collection](./collections). The common methods are also static: `Post.where()`, `Post.orderBy()`, `Post.with()`.

- `findOrFail(id)` and `firstOrFail()` throw `ModelNotFoundException` (`E_MODEL_NOT_FOUND`), which answers 404 in HTTP.
- `fresh()` returns a new copy from the database; `refresh()` reloads the model in place.
- `chunk()`, `chunkById()`, `lazy()` and `cursor()` work as in the [query builder](./queries#large-results).

## Inserting and updating

```ts
import Post from '#app/Models/Post.ts'

const post = new Post()
post.title = 'Hello'
post.body = 'First post'
await post.save()

const created = await Post.create({ title: 'Hi', body: 'Another post' })

created.title = 'Hi there'
await created.save()
await created.update({ votes: 1 })

await Post.where('active', false).update({ votes: 0 }) // a mass update: no model events
```

- `firstOrCreate(attributes, values)`: finds a model, or creates it with the attributes and the values.
- `firstOrNew()`: the same, without saving.
- `updateOrCreate(attributes, values)`: updates the match, or creates it.
- `increment('votes')` / `decrement()`: change a column on the model and in the database.
- `Post.query().upsert(rows, uniqueBy, update)`: fills in the timestamps.

### Changes

```ts
import Post from '#app/Models/Post.ts'

const post = await Post.findOrFail(1)
post.title = 'Changed'
post.isDirty() // true
post.isDirty('title') // true
post.isClean('body') // true
post.getOriginal('title') // the title before the change
await post.save()
post.wasChanged('title') // true
post.getChanges() // { title: 'Changed', updated_at: ... }
```

Changes inside JSON attributes count too: `post.options.theme = 'dark'` makes `options` dirty.

## Mass assignment

`create()`, `fill()` and `update()` take only the attributes listed in `static fillable`. Others are dropped, as in Laravel, so a request cannot set `is_admin` by adding it to a form:

```ts
import Post from '#app/Models/Post.ts'

await Post.create({ title: 'Hi', body: 'x', id: 99 } as Record<string, unknown>) // id is ignored
```

- **Nothing listed.** A model with neither `fillable` nor `guarded` guards every attribute. Mass assigning any of them throws `MassAssignmentException` (`E_MASS_ASSIGNMENT`).
- **`guarded`.** `static guarded = ['is_admin']` allows every attribute except the listed ones. `static guarded = []` allows all of them.
- **Without protection.** `forceFill()` and `forceCreate()` skip it, and so does `Model.unguarded(callback)`, which is handy in seeders.
- **Development.** `Model.preventSilentlyDiscardingAttributes()` makes dropped attributes throw, so a misspelled field fails loudly.

## Deleting models

```ts
import Post from '#app/Models/Post.ts'

const post = await Post.findOrFail(1)
await post.delete()
await Post.destroy(1, 2, 3) // finds and deletes each, with events
await Post.where('active', false).delete() // a mass delete: no model events
```

### Soft deleting

With `static softDeletes = true`, `delete()` sets `deleted_at` instead of removing the row, and queries leave soft-deleted models out. The table needs the column: `table.softDeletes()` in a migration.

```ts
// app/Models/Flight.ts
import { Model } from '@amphion/orm'

export default class Flight extends Model {
  static softDeletes = true
  declare id: number
  declare deleted_at: Temporal.Instant | null
}
```

```ts
import Flight from '#app/Models/Flight.ts'

const flight = await Flight.findOrFail(1)
await flight.delete()
flight.trashed() // true

await Flight.withTrashed().get() // includes deleted ones
await Flight.onlyTrashed().get()
await flight.restore()
await flight.forceDelete() // removes the row
```

## Replicating and comparing

```ts
import Post from '#app/Models/Post.ts'

const post = await Post.findOrFail(1)
const copy = post.replicate().fill({ title: 'Copy' }) // no id and no timestamps
await copy.save()

post.is(copy) // false: same table and connection, different key
post.isNot(copy) // true
```

## Query scopes

### Local scopes

Local scopes are reusable constraints, listed in `static scopes`. Each becomes a method of the model's queries:

```ts
// app/Models/User.ts
import { Model, type ModelQueryBuilder } from '@amphion/orm'

export default class User extends Model {
  static scopes = {
    popular: (query: ModelQueryBuilder<User>) => query.where('votes', '>', 100),
    active: (query: ModelQueryBuilder<User>) => query.where('active', true),
    ofType: (query: ModelQueryBuilder<User>, type: string) => query.where('type', type),
  }

  declare id: number
  declare email: string
  declare votes: number
}
```

```ts
import User from '#app/Models/User.ts'

const users = await User.query().popular().active().orderBy('created_at').get()
const admins = await User.query().ofType('admin').get()
```

::: info Different from Laravel
Laravel finds scopes by method name (`scopePopular`). TypeScript cannot type methods found by name, so scopes are listed in `static scopes`, and the query builder gets typed methods from it.
:::

### Global scopes

A global scope constrains every query of a model. Add it in the model's static `booted()`, which runs once, when the model is first used:

```ts
// app/Models/Flight.ts
import { Model, type ModelQueryBuilder } from '@amphion/orm'

export default class Flight extends Model {
  static booted() {
    this.addGlobalScope('active', (query: ModelQueryBuilder<Flight>) => {
      query.where('active', true)
    })
  }

  declare id: number
}
```

```ts
import Flight from '#app/Models/Flight.ts'

await Flight.query().withoutGlobalScope('active').get()
await Flight.query().withoutGlobalScopes().get()
```

Soft deletes are a global scope named `softDeletes`. A scope's conditions are grouped in parentheses, so an `orWhere()` in a query cannot get around it.

## Events

Models fire Laravel's events:
- `retrieved`;
- `creating`, `created`, `updating`, `updated`, `saving`, `saved`;
- `deleting`, `deleted`, `restoring`, `restored`, `forceDeleting`, `forceDeleted`.

Returning `false` from an `-ing` listener cancels the operation, and `save()` then returns `false`.

```ts
// app/Models/User.ts
import { Model } from '@amphion/orm'

export default class User extends Model {
  static booted() {
    this.creating((user) => {
      user.email = user.email.toLowerCase()
    })
    this.deleting((user) => user.email !== 'root@example.com')
  }

  declare id: number
  declare email: string
}
```

An observer is a class with a method per event. It is built through the container, so it can inject services:

```ts
import User from '#app/Models/User.ts'

class UserObserver {
  created(user: User) {
    console.log(`Welcome, ${user.email}`)
  }
}

User.observe(UserObserver)
```

Mass updates and deletes (`Post.where(...).update()`) run one query and fire no events. `saveQuietly()`, `deleteQuietly()` and `Model.withoutEvents(callback)` skip the events on purpose.

## Route model binding

A controller action gets a model from a route parameter when it lists the model class in `static methods`. This is Amphion's version of Laravel's type-hinted parameter:

```ts
// app/Http/Controllers/PostsController.ts
import type { HttpContext } from '@amphion/http'
import Post from '#app/Models/Post.ts'

export default class PostsController {
  static methods = { show: [Post] } as const

  // Route.get('/posts/{post}', [PostsController, 'show'])
  async show(_ctx: HttpContext, post: Post) {
    return { data: post }
  }
}
```

- **Lookup.** `{post}` is looked up by the primary key, or by `getRouteKeyName()` if the model overrides it. `{post:slug}` looks it up by `slug`.
- **Missing models.** A missing model answers 404 before the action runs.
- **Other routes.** Closures, and actions that do not list the model, get the raw value, as a Laravel action without a type-hint does.
- **Explicit binding.** `Route.model('post', Post)` binds a parameter for every route.

::: info Different from Laravel
Laravel reads the type-hint of the action's parameter. Node cannot see parameter types at runtime, so Amphion reads the action's `static methods` list. The parameter is matched to the model by name: `{post}` for `Post`, `{blogPost}` for `BlogPost`.
:::

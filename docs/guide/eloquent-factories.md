# Model factories

Factories make models with fake data, for tests and [seeders](./seeding), as in Laravel.

```bash
node lyre.ts make:factory PostFactory    # database/factories/PostFactory.ts
node lyre.ts make:model Post -f          # a model and its factory
```

`this.faker` is [Faker](https://fakerjs.dev), for fake data, like Laravel's `$this->faker`. It needs the `@faker-js/faker` package, a dev dependency of new apps (`npm install -D @faker-js/faker` adds it).

```ts
// database/factories/UserFactory.ts
import { Factory } from '@amphion/orm'
import User from '#app/Models/User.ts'

export default class UserFactory extends Factory<User> {
  model = User

  definition() {
    return {
      name: this.faker.person.fullName(),
      email: this.faker.internet.email(),
    }
  }

  /** A state: UserFactory.new().suspended() */
  suspended() {
    return this.state({ suspended: true })
  }
}
```

A model gets `Post.factory()` by naming its factory in a static `newFactory()`:

```ts
// app/Models/User.ts
import { Model } from '@amphion/orm'
import UserFactory from '#database/factories/UserFactory.ts'

export default class User extends Model {
  static fillable = ['name', 'email', 'suspended']
  declare id: number
  declare name: string

  static newFactory() {
    return UserFactory.new()
  }
}
```

## Making and creating models

```ts
import User from '#app/Models/User.ts'
import UserFactory from '#database/factories/UserFactory.ts'

const user = await User.factory().make() // not saved
const saved = await User.factory().create()
const users = await User.factory().count(3).create() // a Collection
const ada = await UserFactory.new().create({ name: 'Ada' }) // overrides the definition
const suspended = await UserFactory.new().count(5).suspended().create()
```

`create()` returns one model, or a collection after `count()`, and the types follow.

- `state(attributes | (attributes) => attributes)` overrides attributes.
- `sequence(...)` gives each model the next state in turn.
- `afterMaking()` / `afterCreating()` run code on each model.

Every method returns a new factory, so a factory can be shared and extended safely.

```ts
import UserFactory from '#database/factories/UserFactory.ts'

await UserFactory.new().count(4).sequence({ role: 'admin' }, { role: 'user' }).create()
await UserFactory.new().count(3).sequence(({ index }) => ({ name: `User ${index}` })).create()
```

## Relationships

```ts
// database/factories/PostFactory.ts
import { Factory } from '@amphion/orm'
import Post from '#app/Models/Post.ts'
import UserFactory from '#database/factories/UserFactory.ts'

export default class PostFactory extends Factory<Post> {
  model = Post

  definition() {
    return {
      title: this.faker.lorem.sentence(),
      user_id: UserFactory.new(), // creates a user and uses its id
    }
  }
}
```

```ts
import User from '#app/Models/User.ts'
import PostFactory from '#database/factories/PostFactory.ts'
import UserFactory from '#database/factories/UserFactory.ts'

// has(): related models created after each model (hasMany, hasOne, belongsToMany)
const author = await User.factory().has(PostFactory.new().count(3)).create()
await User.factory().has(PostFactory.new().count(2), 'posts').create()

// for(): the parent of a belongsTo relation, an existing model or a factory
await PostFactory.new().count(3).for(author).create()
await PostFactory.new().for(UserFactory.new().state({ name: 'Jessica' }), 'user').create()
```

The relation's name is guessed: `has()` uses the related model's plural (`posts`), and `for()` the parent's name (`user`).

::: info Different from Laravel
Laravel also has magic methods like `hasPosts(3)` and `forUser()`. TypeScript cannot type methods made up from relation names, so write `has(PostFactory.new().count(3))`.

Faker is loaded the first time a factory runs, never when a model (which imports its factory) is loaded. A production install without dev dependencies therefore never needs it.
:::

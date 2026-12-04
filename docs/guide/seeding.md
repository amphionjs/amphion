# Seeding

Seeders fill the database with data, as in Laravel. They live in `database/seeders`.

```bash
node lyre.ts make:seeder UserSeeder
```

```ts
// database/seeders/UserSeeder.ts
import { DB, Seeder } from '@amphion/database'

export default class UserSeeder extends Seeder {
  async run() {
    await DB.table('users').insert({ name: 'Ada', email: 'ada@example.com' })
  }
}
```

[Model factories](./eloquent-factories) make large amounts of fake data:

```ts
// database/seeders/PostSeeder.ts
import { Seeder } from '@amphion/database'
import User from '#app/Models/User.ts'
import PostFactory from '#database/factories/PostFactory.ts'

export default class PostSeeder extends Seeder {
  async run() {
    await User.factory().count(10).has(PostFactory.new().count(3)).create()
  }
}
```

`DatabaseSeeder` runs the others with `call()`:

```ts
// database/seeders/DatabaseSeeder.ts
import { Seeder } from '@amphion/database'
import PostSeeder from '#database/seeders/PostSeeder.ts'
import UserSeeder from '#database/seeders/UserSeeder.ts'

export default class DatabaseSeeder extends Seeder {
  async run() {
    await this.call([UserSeeder, PostSeeder])
  }
}
```

- **The container.** Seeders are built through the container, so `static inject` works, and `run()` gets the dependencies listed in `static methods`.
- **Quiet seeders.** `callSilent()` runs seeders without listing them in the output.

## Running seeders

```bash
node lyre.ts db:seed                    # runs DatabaseSeeder
node lyre.ts db:seed --class=UserSeeder # or: node lyre.ts db:seed UserSeeder
node lyre.ts migrate:fresh --seed       # rebuilds the database, then seeds it
```

In production, `db:seed` asks for confirmation; `--force` skips it.

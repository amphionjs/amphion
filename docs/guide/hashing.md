# Hashing

`@amphion/hash` hashes passwords, like Laravel's `Hash` facade. A hash cannot be turned back into the password: to log someone in, you hash what they typed and compare.

- **argon2id** is the default, through the [`argon2`](https://www.npmjs.com/package/argon2) package (the reference C implementation).
- **bcrypt** verifies and makes the hashes Laravel uses by default (`$2y$…`).
- **scrypt** comes from `node:crypto`, with no dependency.

Every hash is salted, and stores its algorithm and cost settings in the string itself.

## Configuration

Register the provider, and optionally add `config/hashing.ts`:

```ts
// bootstrap/providers.ts
import { HashServiceProvider } from '@amphion/hash'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [HashServiceProvider, AppServiceProvider]
```

```ts
// config/hashing.ts
import { defineHashingConfig } from '@amphion/hash'

export default defineHashingConfig({
  driver: 'argon2id',
  argon: { memory: 65536, time: 4, threads: 1 },
  bcrypt: { rounds: 12 },
})
```

Without the file, Amphion uses these values, which are Laravel's. On a typical server one argon2id hash takes about a tenth of a second, which is slow enough to make guessing passwords expensive and fast enough for a login.

::: info Installing argon2 with pnpm or Bun
`argon2` is a native module with an install script. npm and Yarn run it. pnpm and Bun block install scripts until you approve them, so apps made by `create-amphion` list it already:

```yaml
# pnpm-workspace.yaml
allowBuilds:
  argon2: true
```

In an app you set up yourself, run `pnpm approve-builds` once and pick `argon2`.
:::

## Hashing and checking passwords

```ts
import { Hash } from '@amphion/hash'

const hashed = await Hash.make('secret-password')

if (await Hash.check('secret-password', hashed)) {
  // The password matches.
}
```

Hashing is slow on purpose, so `make()` and `check()` return promises. argon2id and scrypt run on Node's thread pool, so other requests carry on meanwhile. bcrypt (bcryptjs, pure JavaScript) runs on the main thread in small slices, so keep it for checking old hashes and use argon2id for new ones.

`check()` returns `false`, without throwing, for an empty, damaged or unknown hash. A password that was stored as plain text by mistake never matches.

### Rehashing

When you raise the costs, or move from bcrypt to argon2id, existing hashes keep working. `needsRehash()` tells you which ones to update, which you can do at the user's next login, when you have the password:

<!-- fragment -->
```ts
if (await Hash.check(password, user.password)) {
  if (Hash.needsRehash(user.password)) {
    user.password = await Hash.make(password)
    await user.save()
  }
}
```

### Moving from a Laravel app

`Hash.check()` picks the driver from the hash, so the `$2y$` (bcrypt) and `$argon2id$` hashes in a Laravel database work as they are. With `needsRehash()` at login, they move to your current driver over time.

::: info Different from Laravel
Laravel's `Hash::check()` uses the configured driver only (and refuses other algorithms when `verify` is on). Amphion's checks any known algorithm, so a migrated app keeps its users' passwords. It never accepts a plain-text value.
:::

### bcrypt's 72-byte limit

bcrypt reads only the first 72 bytes of a password. Laravel 11 refuses longer passwords, and so does Amphion: `make()` throws `E_PASSWORD_TOO_LONG`, and `check()` returns `false` for a longer value. argon2id and scrypt have no such limit. Limit password length in your validation rules either way.

## Other methods

```ts
import { Hash } from '@amphion/hash'

const hashed = await Hash.make('secret-password')
Hash.info(hashed) // { algorithm: 'argon2id', options: { memory: 65536, time: 4, threads: 1 } }
Hash.isHashed(hashed) // true
Hash.isHashed('secret-password') // false
await Hash.driver('bcrypt').make('secret-password') // one driver, whatever the default
```

Add your own driver with `Hash.extend(name, (config) => hasher)`, where the hasher implements the `Hasher` interface.

## The `hashed` cast

On a model, the `hashed` cast hashes a value before it is stored, like Laravel's:

```ts
import { Model } from '@amphion/orm'

export default class User extends Model {
  static casts = { password: 'hashed' } as const
  declare password: string
}
```

```ts
import User from '#app/Models/User.ts'

const user = await User.create({ name: 'Ada', email: 'ada@example.com', password: 'secret-password' })
user.password // '$argon2id$v=19$m=65536,t=4,p=1$...'
```

::: info Different from Laravel
Laravel hashes when you assign the value. Hashing is async in Node, so Amphion hashes when the model is saved, after the `creating` and `updating` events. Until then, the model holds what you assigned. As in Laravel, a value that is already a hash of the configured algorithm is stored as it is, and a hash of another algorithm is refused.
:::

Queries that bypass the model, such as `User.query().update({ password })` or `DB.table('users').insert(...)`, do not hash, as in Laravel.

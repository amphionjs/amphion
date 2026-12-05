# API tokens

The `token` guard of `@amphion/auth` authenticates API clients (mobile apps, scripts, other services) with personal access tokens, like Laravel Sanctum. A client sends its token as `Authorization: Bearer <token>`.

- **Hashed at rest.** Only the SHA-256 of a token's secret is stored, so a copy of the database contains no working token.
- **Revocable at once.** Deleting a token ends it on the next request.
- **Scoped and expiring.** Each token has abilities and an optional expiry, and records when it was last used.

## Setup

Create the `personal_access_tokens` table, like Laravel 11's `install:api`:

```bash
node lyre.ts install:api
node lyre.ts migrate
```

Add an `api` guard with the `token` driver (the default config has one), and protect API routes with `auth:api`:

```ts
// config/auth.ts
import { defineAuthConfig } from '@amphion/auth'

export default defineAuthConfig({
  guards: {
    web: { driver: 'session', provider: 'users' },
    api: { driver: 'token', provider: 'users' },
  },
  providers: {
    users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
  },
})
```

```ts
// routes/api.ts
import { Route } from '@amphion/http'

Route.get('/user', async ({ auth }) => auth.user()).middleware('auth:api')
```

Your User model must extend [`Authenticatable`](./authentication#the-user-model).

## Issuing tokens

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
const { plainTextToken, accessToken } = await user.createToken('cli', ['posts:read'])
```

`plainTextToken` (`<id>|<secret>`) is the only copy of the secret: give it to the client now, because it cannot be read back. A third argument sets an expiry: `createToken('ci', ['*'], new Date(Date.now() + 86_400_000))`.

A mobile app usually trades the user's email and password for a token, as in Sanctum's documentation:

```ts
import { Route } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import '@amphion/auth'
import User from '#app/Models/User.ts'

Route.post('/tokens', async ({ auth, request }) => {
  const { email, password, device_name } = await request.validate(
    vine.object({ email: vine.string().email(), password: vine.string(), device_name: vine.string() }),
  )
  if (!(await auth.guard('web').validate({ email, password }))) {
    throw new ValidationException({ email: ['The provided credentials are incorrect.'] })
  }
  const user = await User.query().where('email', email).firstOrFail()
  return { token: (await user.createToken(device_name)).plainTextToken }
}).middleware('throttle:api-tokens')
```

Throttle such a route ([rate limiting](./rate-limiting)), so passwords cannot be guessed quickly.

## Managing tokens

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
await user.tokens().get() // every token of the user
await user.tokens().where('name', 'cli').delete() // revoke some
```

In a request authenticated by a token, `user.currentAccessToken()` is that token, so `await user.currentAccessToken()?.delete()` revokes it (a logout for API clients).

### Expiry

A token stops working after its own `expires_at`. To limit every token's life as well, set `expiration` on the guard: `api: { driver: 'token', provider: 'users', expiration: '30d' }`.

## Abilities

Abilities say what a token may do. `['*']` (the default) allows everything.

```ts
import { Route } from '@amphion/http'

// Every listed ability.
Route.post('/posts', () => 'created').middleware(['auth:api', 'abilities:posts:read,posts:write'])
// At least one of them.
Route.get('/reports', () => 'reports').middleware(['auth:api', 'ability:reports:read,admin'])
```

A token without them gets `E_MISSING_ABILITY` (403). In code, ask the user:

```ts
import type { HttpContext } from '@amphion/http'
import '@amphion/auth'
import type User from '#app/Models/User.ts'

export async function update({ auth }: HttpContext) {
  // Typed as User once the app sets AuthenticatesAs (see Authentication).
  const user = (await auth.user()) as User | undefined
  if (user?.tokenCan('posts:write')) {
    // ...
  }
}
```

A user authenticated another way, such as the session, can do everything: `tokenCan()` is `true`, as in Sanctum.

::: info Different from Sanctum
- **Bearer tokens only.** The token guard does not also accept the session cookie. For a single-page app on your own domain, use the `web` (session) guard, which [CSRF protection](./csrf) already covers, or list both: `auth:web,api`.
- **No checksum.** The secret has no checksum or prefix for secret scanners.
:::

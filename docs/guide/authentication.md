# Authentication

`@amphion/auth` gives Amphion Laravel's authentication: guards that decide who makes a request, a `User` model that can log in, "remember me", and the `auth` and `guest` middleware.

- The **`session`** guard logs users in with a form and keeps them logged in with the [session](./session). It is the default, for `routes/web.ts`.
- The **`token`** guard authenticates API clients with [API tokens](./api-tokens), like Laravel Sanctum.
- The **`jwt`** guard authenticates with signed JSON Web Tokens, when another service must verify them.

The flows are separate pages: [password reset](./password-reset), [email verification](./email-verification), [two-factor authentication](./two-factor), [passkeys](./passkeys) and [social login](./socialite). The playground's `routes/auth.ts` and `app/Http/Controllers/Auth` put them all together, the way Laravel Breeze does.

## Configuration

Register the provider after the session's, and add `config/auth.ts`:

```ts
// bootstrap/providers.ts
import { AuthServiceProvider } from '@amphion/auth'
import { DatabaseServiceProvider } from '@amphion/database'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HashServiceProvider } from '@amphion/hash'
import { HttpServiceProvider } from '@amphion/http'
import { SessionServiceProvider } from '@amphion/session'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HashServiceProvider,
  HttpServiceProvider,
  DatabaseServiceProvider,
  SessionServiceProvider,
  AuthServiceProvider,
  AppServiceProvider,
]
```

```ts
// config/auth.ts
import { defineAuthConfig } from '@amphion/auth'

export default defineAuthConfig({
  defaults: { guard: 'web' },
  guards: {
    web: { driver: 'session', provider: 'users' },
    api: { driver: 'token', provider: 'users' },
  },
  providers: {
    users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
  },
})
```

The model is imported on first use, so the config file does not load every model at boot. A session guard also takes `rememberDuration` (default `'400d'`).

### The User model

Extend `Authenticatable`, the equivalent of Laravel's `Illuminate\Foundation\Auth\User`. The users table needs a `password` column, and a `remember_token` column (`table.rememberToken()`) for "remember me":

```ts
import { Authenticatable } from '@amphion/auth'

export default class User extends Authenticatable {
  static fillable = ['name', 'email', 'password']
  static casts = { password: 'hashed' } as const
  declare id: number
  declare email: string
  declare password: string
}
```

`Authenticatable` hides `password` and `remember_token` from JSON. If your model sets `static hidden`, keep both in it. The [`hashed` cast](./hashing#the-hashed-cast) hashes the password when the user is saved.

To type the logged-in user once for the whole app, add a file such as `types/auth.ts`:

```ts
import type User from '#app/Models/User.ts'

declare module '@amphion/auth' {
  interface AuthenticatesAs {
    user: User
  }
}
```

## Reading the user

`ctx.auth` is the request's authentication; the `Auth` facade reaches the same object from anywhere in the request.

```ts
import { Auth } from '@amphion/auth'
import { Route } from '@amphion/http'

Route.get('/profile', async ({ auth }) => {
  const user = await auth.user() // the User, or undefined
  const id = await auth.id()
  if (await auth.check()) {
    // logged in
  }
  return { user, same: (await Auth.user()) === user }
})
```

::: info Different from Laravel
Reading the user is async (`await auth.user()`), because it may query the database. Node cannot run a query when a property is read. Once resolved, `auth.getUser()` returns it without waiting.
:::

### Other guards

`auth.guard('api')` is another guard for this request. The `auth:api` middleware makes it the request's default, so `auth.user()` in an API route returns the token's user.

## Logging in

```ts
import { Route } from '@amphion/http'
import '@amphion/auth'

Route.post('/login', async ({ auth, request, response }) => {
  const credentials = { email: request.input('email'), password: request.input('password') }
  if (await auth.attempt(credentials, request.boolean('remember'))) {
    return response.redirect().intended('/dashboard')
  }
  return response.redirect().back().withErrors({ email: 'These credentials do not match our records.' }).onlyInput('email')
})
```

`attemptWhen(credentials, callbacks, remember)` logs in only when every callback agrees, which is how the [two-factor](./two-factor#logging-in-with-a-second-factor) challenge starts.

`attempt()` finds the user by every credential except the password, checks the password, and logs the user in. It returns `false` when they do not match.

On login:
- **The session gets a new id and CSRF token** (session fixation).
- **An outdated hash is replaced.** If the password's hash uses another algorithm or cost, it is rehashed (set `rehashOnLogin: false` in `config/auth.ts` to stop it).
- **Unknown emails take as long as wrong passwords.** When no user matches, a throwaway hash is still checked, so the response time does not reveal which emails exist.

Other ways in:

```ts
import type { HttpContext } from '@amphion/http'
import '@amphion/auth'
import User from '#app/Models/User.ts'

export async function examples({ auth }: HttpContext) {
  const user = await User.findOrFail(1)
  await auth.login(user) // log a user in
  await auth.login(user, true) // ...and remember them
  await auth.loginUsingId(1)
  await auth.once({ email: 'ada@example.com', password: 'secret' }) // this request only
  await auth.validate({ email: 'ada@example.com', password: 'secret' }) // check, no login
}
```

### Remember me

With `remember: true`, the user gets an encrypted `remember_web` cookie that lasts 400 days. When their session expires, the cookie logs them back in, and `auth.viaRemember()` is `true` for that request. Ask for the password again before sensitive actions on such requests.

## Logging out

```ts
import { Route } from '@amphion/http'
import '@amphion/auth'

Route.post('/logout', async ({ auth, response }) => {
  await auth.logout()
  return response.redirect().to('/')
})
```

`logout()`:
- forgets the user;
- deletes the "remember me" cookie;
- gives the user a new remember token, which ends "remember me" on all their devices;
- invalidates the session: it is emptied and gets a new id and CSRF token.

::: info Different from Laravel
Laravel's `logout()` leaves invalidating the session to your controller. Amphion does it in `logout()`, so it cannot be forgotten.
:::

### Logging out other devices

```ts
import type { HttpContext } from '@amphion/http'
import '@amphion/auth'

export async function logoutOthers({ auth, request }: HttpContext) {
  const ok = await auth.logoutOtherDevices(String(request.input('password')))
  return { ok } // false when the password is wrong
}
```

It rehashes the user's password. Every session keeps a fingerprint of the password hash, so the user's sessions on other devices no longer match and are logged out, while this one stays. A password change (a reset, for example) logs out other sessions the same way.

## Confirming the password

Before a page that changes how the user logs in (two-factor settings, passkeys, the email), ask for the password again, like Laravel's `password.confirm` middleware:

```ts
import { Route } from '@amphion/http'
import { ValidationException } from '@amphion/validator'
import type User from '#app/Models/User.ts'

Route.get('/confirm-password', () => 'the password form').name('password.confirm').middleware('auth')

Route.post('/confirm-password', async ({ auth, request, response, session }) => {
  const user = (await auth.user()) as User
  if (!(await auth.validate({ email: user.email, password: request.input('password') }))) {
    throw new ValidationException({ password: ['The provided password is incorrect.'] })
  }
  session.passwordConfirmed()
  return response.redirect().intended('/dashboard')
}).middleware('auth')

Route.get('/user/security', () => 'settings').middleware(['auth', 'password.confirm'])
```

A confirmation lasts 3 hours (`passwordTimeout` in `config/auth.ts`). Until then, browsers are sent to the `password.confirm` route and come back after it; JSON clients get 423 (`E_PASSWORD_CONFIRMATION_REQUIRED`).

## Protecting routes

The `auth` middleware lets only logged-in users through:

```ts
import { Route } from '@amphion/http'

Route.get('/dashboard', () => 'Welcome back').middleware('auth')
Route.get('/api/user', async ({ auth }) => auth.user()).middleware('auth:api')
```

- **Guests** get `E_UNAUTHENTICATED` (401). JSON clients receive `{ "message": "Unauthenticated." }`. Browsers are redirected to the `login` route, and the page they wanted is remembered for `redirect().intended()`.
- **Several guards:** `auth:web,api` lets in a user of either; the first that has one becomes the request's default.

The `guest` middleware does the opposite, for pages such as the login form: logged-in users are redirected to the `dashboard` or `home` route, or `/`.

Change both targets in `bootstrap/app.ts`, like Laravel 11:

```ts
import { Application } from '@amphion/core'
import '@amphion/auth'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withMiddleware((middleware) => {
    middleware.redirectGuestsTo('/sign-in')
    middleware.redirectUsersTo('/home')
  })
  .create()
```

## Events

Listen with `Auth.on()`, for example in a service provider's `boot()`:

```ts
import { Auth } from '@amphion/auth'

Auth.on('login', ({ user, remember }) => {
  console.error(`User ${String(user.getAuthIdentifier())} logged in (remember: ${remember})`)
})
```

Events: `attempting`, `validated`, `failed`, `login`, `authenticated`, `logout`, `otherDeviceLogout`, `lockout`, `registered`, `verified` and `passwordReset`. Credentials in the payloads never include the password.

::: info Different from Laravel
These are callbacks on the auth manager, not Laravel events: the event dispatcher arrives in Phase 7. Laravel's `Attempting` and `Failed` events carry the password; Amphion's never do.
:::

## The JWT guard

```ts
// config/auth.ts
import { defineAuthConfig } from '@amphion/auth'

export default defineAuthConfig({
  guards: {
    jwt: { driver: 'jwt', provider: 'users', secret: process.env.JWT_SECRET, ttl: '15m' },
  },
  providers: {
    users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
  },
})
```

It needs the `jose` package (`npm install jose`) and a secret of at least 32 bytes. `guard('jwt').attempt(credentials)` returns a token (or `false`), and `login(user)` makes one.

Clients send it as `Authorization: Bearer <token>`. Only the configured algorithm is accepted, never `none`. A JWT cannot be revoked before it expires, so keep `ttl` short. Prefer [API tokens](./api-tokens), which can be revoked, unless another service must verify the tokens itself.

## Custom guards and providers

<!-- fragment -->
```ts
import { Auth } from '@amphion/auth'

Auth.provider('ldap', (config) => new LdapUserProvider(config))
Auth.extend('header', (name, config, ctx, manager) => new HeaderGuard(name, ctx, manager))
```

A provider implements `UserProvider`, and a guard implements `Guard` (or `StatefulGuard`).

# Sessions

HTTP requests do not remember each other. A session keeps data about one visitor across requests: who is logged in, a flash message, the form a validation sent back. `@amphion/session` gives Amphion Laravel's sessions.

Sessions run on the routes in `routes/web.ts` (the `web` middleware group). API routes have none: they use tokens instead.

## Configuration

Register the provider after `HttpServiceProvider`, and add `config/session.ts`:

```ts
// bootstrap/providers.ts
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HttpServiceProvider } from '@amphion/http'
import { SessionServiceProvider } from '@amphion/session'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HttpServiceProvider,
  SessionServiceProvider,
  AppServiceProvider,
]
```

```ts
// config/session.ts
import { defineSessionConfig } from '@amphion/session'

export default defineSessionConfig({
  driver: 'database',
  lifetime: '120m',
  expireOnClose: false,
  cookie: 'myapp_session',
})
```

| Option | Default | Meaning |
| --- | --- | --- |
| `driver` | `cookie` | Where the data is kept (below) |
| `lifetime` | `'120m'` | How long an idle session lives: milliseconds or a duration |
| `expireOnClose` | `false` | End the session when the browser closes |
| `cookie` | `amphion_session` | The session cookie's name |
| `path`, `domain` | `/`, the current host | Where the cookie is sent |
| `secure` | on in production and on HTTPS | Send the cookie over HTTPS only |
| `httpOnly` | `true` | Hide the cookie from scripts |
| `sameSite` | `'lax'` | `'lax'`, `'strict'` or `'none'` |
| `table`, `connection` | `sessions`, the default | For the `database` driver |
| `lottery` | `[2, 100]` | How often a request removes expired sessions |

The session cookie holds only the session id, encrypted with the app key, so it needs [`APP_KEY`](./encryption).

### Drivers

- **`database`**: a table on the server. It needs the sessions table, which `node lyre.ts make:session-table` creates as a migration (Laravel's columns), then `node lyre.ts migrate`. Laravel 11 apps use this driver by default.
- **`cookie`**: the data is encrypted into a second cookie, so nothing is stored on the server. It must stay under about 4 KB (`E_SESSION_TOO_LARGE` otherwise). The data carries its own expiry, `lifetime` after the last request, but until then the server cannot end a session: someone who kept a copy of the cookie can replay it, even after a logout. Use it only for small, low-risk data.
- **`memory`**: in the process's memory, for tests. Sessions are lost on restart and not shared between processes.

Redis arrives with the cache in Phase 7. Add your own driver with `SessionManager.extend(name, (ctx, manager) => handler)`, where the handler implements `SessionHandler`.

## Using the session

Reach the session through the context, the request, or the `session()` helper:

```ts
import { Route } from '@amphion/http'
import { session } from '@amphion/session'

Route.get('/dashboard', ({ session: store, request }) => {
  store.put('last_page', 'dashboard')
  request.session().get('last_page') // the same session
  return { theme: session('theme', 'light') }
})
```

### Reading and writing

```ts
import { session } from '@amphion/session'

const store = session()
store.get('key', 'default') // a value, or the default (or a function that makes one)
store.all()
store.has('key') // present and not null
store.exists('key') // present, even if null
store.missing('key')

store.put('key', 'value')
store.put({ theme: 'dark', locale: 'en' })
store.push('user.teams', 'developers') // add to an array
store.increment('count')
store.decrement('count')
const value = store.pull('key') // read and remove
await store.remember('users', async () => ['ada']) // stored on first call
store.forget('key')
store.flush() // remove everything
```

Keys may use dots (`'user.teams'`). Values must survive `JSON.stringify()`: a `Temporal` or `Date` comes back as a string.

### Flash data

Flash data lives for the next request only, which suits status messages after a redirect:

```ts
import { Route } from '@amphion/http'
import '@amphion/session'

Route.post('/profile', ({ response }) =>
  response.redirect().route('profile').with('status', 'Profile updated!'),
)

Route.get('/profile', ({ session }) => ({ status: session.get('status', null) })).name('profile')
```

On the session itself: `flash(key, value)`, `now(key, value)` (this request only), `reflash()` and `keep('key')` (one more request).

### Regenerating the session id

After a login, give the session a new id, so an id an attacker planted before login is worthless (session fixation). On logout, empty it:

```ts
import { session } from '@amphion/session'

await session().regenerate() // new id and CSRF token, data kept
await session().invalidate() // data removed, new id and token
```

[Authentication](./authentication) does both for you: `auth.login()` regenerates the session, and `auth.logout()` invalidates it.

::: info Different from Laravel
An id the store does not know is never adopted: the session starts with a new one, like PHP's strict mode. Laravel keeps a well-formed id even if no session has it.
:::

## Validation errors and old input

When a form fails validation on a web route, Amphion redirects back with the errors and the input, as Laravel does. The next page reads them:

```ts
import { Route } from '@amphion/http'
import '@amphion/session'

Route.get('/register', ({ request, session }) => {
  const errors = session.errors() // a MessageBag
  return {
    email: request.old('email', ''),
    emailError: errors.first('email'),
  }
})
```

- **Passwords are never flashed back:** `password`, `password_confirmation` and `current_password`. Add fields with `exceptions.dontFlash('card_number')` in `withExceptions()`.
- **Where it goes:** `back()` (the `Referer`, else the last page of the session). Set `redirectTo` on a `ValidationException` to go elsewhere, and `errorBag` to name the bag on pages with several forms.
- **JSON clients** still get the 422 response with `{ message, errors }`.

You can flash input and errors yourself too:

```ts
import { Route } from '@amphion/http'
import '@amphion/session'

Route.post('/login', ({ response }) =>
  response.redirect().back().withErrors({ email: 'These credentials do not match our records.' }).onlyInput('email'),
)
```

`request.flash()`, `flashOnly()` and `flashExcept()` flash the input without redirecting.

## The previous page

`StartSession` records each full page a browser loads (GET, not AJAX or a prefetch). `redirect().back()` and `url().previous()` use it when the request has no `Referer` header.

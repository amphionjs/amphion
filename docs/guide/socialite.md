# Social login

`@amphion/socialite` logs users in with another site's account, like Laravel Socialite: GitHub, Google, or any OpenID Connect provider. It uses [openid-client](https://github.com/panva/openid-client) for the protocol.

- **Every login uses PKCE** and a one-time `state` in the session, so a forged or replayed callback is refused.
- **OpenID Connect providers** also get a `nonce`, which the ID token must carry.

Register `SocialiteServiceProvider` after `SessionServiceProvider`, and describe the providers in `config/services.ts`, like Laravel's:

```ts
// config/services.ts
import { defineServicesConfig } from '@amphion/socialite'

export default defineServicesConfig({
  github: {
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    redirect: '/auth/github/callback',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirect: '/auth/google/callback',
  },
  company: {
    driver: 'oidc',
    issuer: 'https://login.example.com',
    clientId: process.env.SSO_CLIENT_ID,
    clientSecret: process.env.SSO_CLIENT_SECRET,
    redirect: '/auth/company/callback',
  },
})
```

Declare the variables in `bootstrap/env.ts` (`Env.string().optional()`) to read them typed through `env.get()`.

- **Drivers:**
  - `github`: GitHub's OAuth app;
  - `google`: OpenID Connect at `accounts.google.com`;
  - `oidc`: any provider with an `issuer` that publishes `/.well-known/openid-configuration`.
- **`redirect`:** a path in your app or a full URL. Register exactly that URL with the provider.
- **GitHub Enterprise:** set `authorizeUrl`, `tokenUrl` and `apiUrl`.

## The routes

```ts
import { Route } from '@amphion/http'
import { Socialite } from '@amphion/socialite'
import User from '#app/Models/User.ts'

Route.get('/auth/github/redirect', () => Socialite.driver('github').redirect())

Route.get('/auth/github/callback', async ({ auth, response }) => {
  const github = await Socialite.driver('github').user()
  const user = await User.query().where('github_id', github.id).first()
  if (user === undefined) return response.redirect().to('/register')
  await auth.login(user)
  return response.redirect().intended('/dashboard')
})
```

`user()` returns a `SocialiteUser`:
- `id`, `nickname`, `name`, `email`, `emailVerified` and `avatar`;
- `token`, `refreshToken`, `expiresIn` and `approvedScopes`;
- `raw`, the provider's own data.

For GitHub, `email` is the primary verified address when the `user:email` scope allows it.

- **Scopes:** `.scopes(['repo'])` adds some, `.setScopes([...])` replaces them.
- **Parameters:** `.with({ prompt: 'consent' })` adds parameters to the authorization URL.

`E_SOCIALITE_INVALID_STATE` (400) is a callback that does not match its browser's login. `E_SOCIALITE_FAILED` (400) is a provider that refused, or an answer that did not verify.

::: warning Linking accounts by email
Do not log a provider's user into an existing account only because the emails match. Anyone who controls that address at the provider would get the account. Store the provider's `id` (`github_id` above) and match on it. Let users link a provider after logging in.
:::

::: info Different from Laravel Socialite
- **No `stateless()`.** Every login keeps its state and PKCE verifier in the session.
- **Async.** `redirect()` and `user()` are async: an OpenID provider's metadata is fetched once, then cached.
- **Plain http** is accepted only for a provider on this machine (`localhost`, `127.0.0.1`), for local development.
:::

The playground's "Log in with GitHub" (`app/Http/Controllers/Auth/GitHubLoginController.ts`) creates the user on first login, refuses to take over an existing account by email, and asks for the [two-factor](./two-factor) code when it is on.

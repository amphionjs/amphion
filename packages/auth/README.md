# @amphion/auth

Laravel's authentication for Amphion: a session guard with "remember me", API tokens like Sanctum (hashed at rest, revocable, with abilities and expiry), an optional JWT guard, the `Authenticatable` user model, and the `auth`, `guest`, `verified`, `password.confirm`, `abilities` and `ability` middleware. The flows too, like Fortify: password reset, email verification, password confirmation, two-factor authentication (TOTP with hashed recovery codes) and passkeys (WebAuthn, through the optional `@simplewebauthn/server`).

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Route } from '@amphion/http'

Route.post('/login', async ({ auth, request, response }) => {
  const ok = await auth.attempt({ email: request.input('email'), password: request.input('password') })
  return ok ? response.redirect().intended('/dashboard') : response.redirect().back()
})

Route.get('/api/user', async ({ auth }) => auth.user()).middleware('auth:api')
```

Read the guide: [authentication](https://github.com/amphionjs/amphion/blob/master/docs/guide/authentication.md), [API tokens](https://github.com/amphionjs/amphion/blob/master/docs/guide/api-tokens.md), [password reset](https://github.com/amphionjs/amphion/blob/master/docs/guide/password-reset.md), [two-factor authentication](https://github.com/amphionjs/amphion/blob/master/docs/guide/two-factor.md), [passkeys](https://github.com/amphionjs/amphion/blob/master/docs/guide/passkeys.md).

> **Status: alpha (v0.5).** First released in v0.3. v0.5: with `@amphion/translation` installed, the password broker's messages (`passwords.sent`, …) are translated into the request's locale.

## License

MIT

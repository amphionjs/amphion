# @amphion/auth

Laravel's authentication for Amphion: a session guard with "remember me", API tokens like Sanctum (hashed at rest, revocable, with abilities and expiry), an optional JWT guard, the `Authenticatable` user model, and the `auth`, `guest`, `abilities` and `ability` middleware.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Route } from '@amphion/http'

Route.post('/login', async ({ auth, request, response }) => {
  const ok = await auth.attempt({ email: request.input('email'), password: request.input('password') })
  return ok ? response.redirect().intended('/dashboard') : response.redirect().back()
})

Route.get('/api/user', async ({ auth }) => auth.user()).middleware('auth:api')
```

Read the guide: [authentication](https://github.com/amphionjs/amphion/blob/master/docs/guide/authentication.md), [API tokens](https://github.com/amphionjs/amphion/blob/master/docs/guide/api-tokens.md).

> **Status: pre-alpha.** Built in Phase 5; not released yet.

## License

MIT

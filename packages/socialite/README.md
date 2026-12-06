# @amphion/socialite

Logging in with GitHub, Google or any OpenID Connect provider, like Laravel Socialite: the authorization code flow with PKCE, a one-time `state` (and an OpenID `nonce`) in the session, through [openid-client](https://github.com/panva/openid-client).

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Route } from '@amphion/http'
import { Socialite } from '@amphion/socialite'

Route.get('/auth/github/redirect', () => Socialite.driver('github').redirect())
Route.get('/auth/github/callback', async () => {
  const github = await Socialite.driver('github').user() // id, name, email, avatar, token...
  // find the local user by github.id, then log them in
})
```

Read the guide: [social login](https://github.com/amphionjs/amphion/blob/master/docs/guide/socialite.md).

> **Status: alpha (v0.4).** First released in v0.3; unchanged in v0.4.

## License

MIT

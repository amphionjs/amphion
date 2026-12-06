# @amphion/session

Laravel's sessions for Amphion: database, cookie and memory drivers, flash data, old input and validation errors after a redirect, and CSRF protection on every web route (the session token plus a `Sec-Fetch-Site` / `Origin` check).

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Route } from '@amphion/http'
import { csrfField } from '@amphion/session'

Route.get('/profile', ({ session }) => `
  <p>${session.get('status', '')}</p>
  <form method="POST" action="/profile">${csrfField()}<button>Save</button></form>
`)

Route.post('/profile', ({ response }) =>
  response.redirect().back().with('status', 'Profile updated!'),
)
```

Read the guide: [sessions](https://github.com/amphionjs/amphion/blob/master/docs/guide/session.md), [CSRF protection](https://github.com/amphionjs/amphion/blob/master/docs/guide/csrf.md).

> **Status: alpha (v0.4).** First released in v0.3; unchanged in v0.4.

## License

MIT

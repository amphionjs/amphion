# @amphion/inertia

The [Inertia](https://inertiajs.com) v3 server adapter, like Laravel's: pages are React components that get their data as props from your routes and controllers, with no API to write. Typed props (`InferPageProps<typeof UsersController, 'index'>`), partial reloads, `optional()`, `defer()`, `merge()`, `once()` and `always()` props, the `HandleInertiaRequests` middleware with shared data and validation errors, the asset version check, history encryption, and server-side rendering **in the app's own process** (or on a separate Inertia SSR server).

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { inertia } from '@amphion/inertia'

export default class UsersController {
  index() {
    return inertia('Users/Index', { users: [{ id: 1, name: 'Ada' }] })
  }
}
```

```tsx
// resources/js/pages/Users/Index.tsx
import type { InferPageProps } from '@amphion/inertia'
import type UsersController from '#app/Http/Controllers/UsersController.ts'

export default function Index({ users }: InferPageProps<typeof UsersController, 'index'>) {
  return <ul>{users.map((user) => <li key={user.id}>{user.name}</li>)}</ul>
}
```

Read the guide: [Inertia and React](https://github.com/amphionjs/amphion/blob/master/docs/guide/frontend.md).

> **Status: alpha.** Not released yet: first release in v0.5.

## License

MIT

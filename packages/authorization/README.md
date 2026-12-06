# @amphion/authorization

Laravel's gates and policies for Amphion: `Gate.define()`, policy classes found by model name (`app/Policies/PostPolicy.ts`), `ctx.authorize()`, the `can` middleware and `route.can()`, and `lyre make:policy`.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Gate } from '@amphion/authorization'

Gate.define('update-post', (user: User, post: Post) => user.id === post.user_id)

// In a route or controller:
await ctx.authorize('update', post) // PostPolicy.update(user, post), or 403
```

Read the guide: [authorization](https://github.com/amphionjs/amphion/blob/master/docs/guide/authorization.md).

> **Status: alpha (v0.4).** First released in v0.3; unchanged in v0.4.

## License

MIT

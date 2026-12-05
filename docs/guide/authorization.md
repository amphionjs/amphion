# Authorization

[Authentication](./authentication) says who the user is; authorization says what they may do. `@amphion/authorization` gives Amphion Laravel's two tools:

- **Gates** are callbacks for actions that are not tied to a model, such as "view the admin dashboard".
- **Policies** are classes that group the rules for one model, such as `PostPolicy`.

Register `AuthorizationServiceProvider` after `AuthServiceProvider` in `bootstrap/providers.ts`. Define gates and policies in a service provider's `boot()`.

## Gates

```ts
import { Gate } from '@amphion/authorization'
import type Post from '#app/Models/Post.ts'
import type User from '#app/Models/User.ts'

Gate.define('update-post', (user: User, post: Post) => user.id === post.user_id)

export async function check(post: Post) {
  if (await Gate.allows('update-post', post)) {
    // the current user may update the post
  }
  await Gate.authorize('update-post', post) // throws E_UNAUTHORIZED_ACTION (403) if not
}
```

Checks use the current request's user. Other ways to ask: `denies()`, `check(['a', 'b'])` (all), `any([...])`, `none([...])`, and `Gate.forUser(user).allows(...)` for another user.

::: info Different from Laravel
Checks are async (`await Gate.allows(...)`), because the user, and often the answer, come from the database.
:::

### Guests

A gate is never called for guests: they are denied. To let a gate decide for guests too, pass `{ guests: true }`. The user is then `undefined`:

```ts
import { Gate } from '@amphion/authorization'
import type User from '#app/Models/User.ts'

Gate.define('view-pricing', (user: User | undefined) => user === undefined || !user.email.endsWith('@competitor.example'), { guests: true })
```

::: info Different from Laravel
Laravel calls a gate for guests when its user parameter is nullable (`?User`). TypeScript types are gone at runtime, so Amphion asks for `{ guests: true }`. A policy lists such methods in `static guests = ['view']`.
:::

### Responses with a message

Return an `AuthResponse` to explain a denial:

```ts
import { AuthResponse, Gate } from '@amphion/authorization'
import type User from '#app/Models/User.ts'

Gate.define('edit-settings', (user: User) =>
  user.email.endsWith('@example.com') ? AuthResponse.allow() : AuthResponse.deny('You must be on the team.'),
)

export async function message() {
  const response = await Gate.inspect('edit-settings')
  return response.allowed() ? 'ok' : response.message
}
```

- `AuthResponse.deny(message, code)` sets the message and a code for the client.
- `denyWithStatus(402)` changes the HTTP status.
- `denyAsNotFound()` answers 404, so the client cannot tell that the resource exists.

### Before and after

```ts
import { Gate } from '@amphion/authorization'
import type User from '#app/Models/User.ts'

// Administrators may do everything: an answer other than undefined decides.
Gate.before((user) => ((user as User).email === 'admin@example.com' ? true : undefined))
```

`Gate.after()` callbacks run last and count only when nothing else answered.

## Policies

Generate one for a model:

```bash
node lyre.ts make:policy PostPolicy --model=Post
```

```ts
// app/Policies/PostPolicy.ts
import type Post from '#app/Models/Post.ts'
import type User from '#app/Models/User.ts'

export default class PostPolicy {
  update(user: User, post: Post): boolean {
    return user.id === post.user_id
  }

  create(user: User): boolean {
    return user.email_verified_at !== null
  }
}
```

The gate finds `app/Policies/PostPolicy.ts` for the `Post` model by name, as Laravel does. To register a policy elsewhere, call `Gate.policy(Post, PostPolicy)`. Policies are built through the container, so they can declare `static inject`.

Then check with the model as the first argument:

```ts
import { Gate } from '@amphion/authorization'
import Post from '#app/Models/Post.ts'

export async function examples(post: Post) {
  await Gate.allows('update', post) // PostPolicy.update(user, post)
  await Gate.allows('create', Post) // PostPolicy.create(user): the class selects the policy
}
```

- **Names:** `view-any` calls `viewAny()`.
- **`before()`:** a `before(user, ability)` method on the policy runs before its other methods.

## In routes and controllers

`ctx.authorize()` throws unless the user may, like a Laravel controller's `$this->authorize()`:

```ts
import type { HttpContext } from '@amphion/http'
import '@amphion/authorization'
import Post from '#app/Models/Post.ts'

export default class PostsController {
  static methods = { update: [Post] } as const

  async update(ctx: HttpContext, post: Post) {
    await ctx.authorize('update', post)
    // ...
  }
}
```

Or authorize before the route runs, with the `can` middleware or `route.can()`:

```ts
import { Route } from '@amphion/http'
import '@amphion/authorization'
import Post from '#app/Models/Post.ts'

Route.model('post', Post)
Route.put('/posts/{post}', () => 'updated').middleware('can:update,post')
Route.delete('/posts/{post}', () => 'deleted').can('delete', 'post')
Route.post('/posts', () => 'created').can('create', Post)
```

A name that matches a route parameter passes that parameter. Bind it to the model with `Route.model()`, or implicit binding, so the policy gets a `Post`.

A denied check is `E_UNAUTHORIZED_ACTION` (403, "This action is unauthorized."), with the response's message, status and code when it has them. It is the same `AuthorizationException` a [Form Request's](./validation) `authorize()` throws.

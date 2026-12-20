# Amphion

**A TypeScript-first Node.js framework with the developer experience of Laravel.**

[![Weekly downloads](https://img.shields.io/npm/dw/@amphion/core?label=weekly%20downloads)](https://www.npmjs.com/package/@amphion/core)

In Greek myth, Amphion built the walls of Thebes by playing his lyre, and the stones moved into place by themselves. That is the idea behind this framework: you write expressive code, and the heavy lifting falls into place.

Amphion brings Laravel's ideas to Node.js: a service container, service providers, an Eloquent-style ORM, Artisan-style commands, queues, events, mail and more. It is built for modern Node.js, with TypeScript, ES modules and secure defaults from the start.

> **Status: alpha (v0.5).** Amphion is in early development and is not ready for production. v0.5 covers the container, configuration, HTTP, the `lyre` CLI, the database, the ORM, security (sessions, CSRF protection, authentication including two-factor and passkeys, authorization and rate limiting), Amphion's own validator and development error page, and the frontend: React pages through Inertia with server-side rendering, Vite, and translations. APIs may still change before 1.0.

## Why Amphion?

- **Feels like Laravel.** The same folder structure, naming and fluent APIs. If you know Laravel, you already know most of Amphion.
- **Type-safe end to end.** Routes, config, environment variables, validation output and model attributes are all typed, so many mistakes are caught before your code runs.
- **Secure by default.** Encrypted cookies, signed URLs, strict CORS, security headers, mass assignment protection and no stack traces in production. To turn a security feature off, you have to opt out explicitly.
- **No build step in development.** Your app's `.ts` files run directly through Node.js's built-in type stripping. Restarts are instant.
- **Built for long-running processes.** Request state is isolated with `AsyncLocalStorage`, so data from one user's request never leaks into another's. Database transactions follow your code the same way.

## Requirements

- Node.js 24 LTS or newer
- pnpm, npm or yarn
- SQLite (built into Node.js, nothing to install), PostgreSQL, or MySQL/MariaDB

## Getting started

```bash
npm create amphion@latest my-app
cd my-app
npm install
node lyre.ts migrate   # creates the SQLite database
npm run dev            # http://localhost:3000, with Vite; restarts on changes
```

To use PostgreSQL or MySQL instead, set `DB_CONNECTION` and `DB_URL` in `.env`.

All official packages live under the `@amphion` scope on npm. The unscoped `amphion` package on npm is an unrelated project.

## Quick look

Everything in this section works with v0.5.

### Routes

```ts
// routes/api.ts
import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'

Route.get('/status', () => ({ status: 'ok' })).name('status')

Route.apiResource('posts', PostsController)
Route.get('/posts/{post}/comments', [PostsController, 'comments']).name('posts.comments')
```

### Controllers

```ts
// app/Http/Controllers/PostsController.ts
import type { HttpContext } from '@amphion/http'
import StorePostRequest from '#app/Http/Requests/StorePostRequest.ts'
import Post from '#app/Models/Post.ts'

export default class PostsController {
  // Extra arguments of an action, after the HttpContext. Listing a model binds {post} to it.
  static methods = { store: [StorePostRequest], show: [Post], comments: [Post] } as const

  async index() {
    return Post.query().with('author').latest().paginate(15)
  }

  async store({ response }: HttpContext, request: StorePostRequest) {
    const post = await Post.create(await request.validated())
    response.status(201).json({ data: post })
  }

  async show(_ctx: HttpContext, post: Post) {
    return { data: await post.load('author') } // a missing post is a 404 before this runs
  }

  async comments(_ctx: HttpContext, post: Post) {
    return post.comments().where('approved', true).latest().get()
  }
}
```

### Validation with Form Requests

```ts
// app/Http/Requests/StorePostRequest.ts
import { FormRequest, v } from '@amphion/validator'

export default class StorePostRequest extends FormRequest {
  rules() {
    return v.object({
      title: v.string().min(3).max(120).unique('posts'),
      body: v.string().min(10),
      published_at: v.datetime().nullable(),
    })
  }
}
```

Laravel's rules, typed: `await request.validated()` returns `{ title: string; body: string; published_at: Temporal.Instant | null }`. Invalid input gets a 422 response with Laravel's error format and messages.

### Models

```ts
// app/Models/Post.ts
import { belongsTo, hasMany, Model } from '@amphion/orm'
import Comment from '#app/Models/Comment.ts'
import User from '#app/Models/User.ts'

export default class Post extends Model {
  static fillable = ['title', 'body', 'published_at']
  static casts = { published_at: 'datetime' } as const

  declare id: number
  declare title: string
  declare body: string
  declare published_at: Temporal.Instant | null

  author() {
    return belongsTo(this, User, 'user_id')
  }

  comments() {
    return hasMany(this, Comment)
  }
}
```

```ts
import { DB } from '@amphion/database'
import Post from '#app/Models/Post.ts'

const posts = await Post.where('votes', '>', 100).with('author', 'comments').get()
posts.first()?.getRelation('author')?.name // loaded relations are read with getRelation()

await DB.transaction(async () => {
  const post = await Post.create({ title: 'Hello', body: 'First post' })
  await post.comments().create({ body: 'Nice!' }) // joins the transaction on its own
})
```

### Migrations

```ts
// database/migrations/2026_12_04_000000_create_posts_table.ts
import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  async up() {
    await Schema.create('posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained().cascadeOnDelete()
      table.string('title')
      table.text('body')
      table.timestamp('published_at').nullable()
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('posts')
  }
}
```

### Authentication and authorization

```ts
// routes/web.ts
import { Route } from '@amphion/http'

Route.post('/login', async ({ auth, request, response }) => {
  const credentials = { email: request.input('email'), password: request.input('password') }
  if (await auth.attempt(credentials, request.boolean('remember'))) {
    return response.redirect().intended('/dashboard')
  }
  return response.redirect().back().withErrors({ email: 'These credentials do not match our records.' })
}).middleware('throttle:login')

Route.get('/dashboard', async ({ auth }) => `Hello, ${(await auth.user())?.name}`).middleware(['auth', 'verified'])
```

```ts
// app/Policies/PostPolicy.ts: found by name for the Post model
import type Post from '#app/Models/Post.ts'
import type User from '#app/Models/User.ts'

export default class PostPolicy {
  update(user: User, post: Post): boolean {
    return user.id === post.user_id
  }
}

// In a controller: 403 unless the user wrote the post.
await ctx.authorize('update', post)
```

Sessions and CSRF protection are on for every web route, passwords are hashed with argon2id, and the same app can issue API tokens (`user.createToken()`), add two-factor authentication or passkeys, and log users in with GitHub or Google.

### Pages with Inertia and React

A controller returns a page and its props; the page is a React component, and its props are typed from the controller:

```ts
// app/Http/Controllers/PostsController.ts
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import Post from '#app/Models/Post.ts'

export default class PostsController {
  async index() {
    const posts = await Post.query().latest().limit(20).get()
    return inertia('Posts/Index', {
      title: __('posts.title'), // from lang/en/posts.json, lang/de/posts.json...
      posts: posts.all().map((post) => ({ id: post.id, title: post.title })),
    })
  }
}
```

```tsx
// resources/js/pages/Posts/Index.tsx
import type { InferPageProps } from '@amphion/inertia'
import type PostsController from '#app/Http/Controllers/PostsController.ts'

export default function Index({ title, posts }: InferPageProps<typeof PostsController, 'index'>) {
  return (
    <>
      <h1>{title}</h1>
      <ul>{posts.map((post) => <li key={post.id}>{post.title}</li>)}</ul>
    </>
  )
}
```

The first visit gets HTML rendered on the server; the next ones swap the page without a reload. Vite builds the pages (`npm run dev` runs its dev server next to the app), and every script carries the response's CSP nonce, so the default policy needs no `'unsafe-inline'`.

### Dependency injection without decorators

```ts
// app/Services/PostStats.ts
import { ConfigRepository } from '@amphion/core'
import { DatabaseManager } from '@amphion/database'

export default class PostStats {
  static inject = [ConfigRepository, DatabaseManager] as const

  config: ConfigRepository
  db: DatabaseManager

  constructor(config: ConfigRepository, db: DatabaseManager) {
    this.config = config
    this.db = db
  }
}
```

The container reads `static inject` to resolve constructor arguments, and `static methods` for the extra arguments of a method (such as a Form Request in a controller action). In app code you can also write `stats = resolve(PostStats)`. Amphion avoids decorators so your code runs with Node.js's native type stripping, with no compiler in between.

### The CLI

Amphion's command line is called **lyre**, after Amphion's lyre. It is the counterpart of Laravel's `artisan`.

```bash
node lyre.ts make:model Post -mf          # a model, its migration and its factory
node lyre.ts make:controller Posts --resource
node lyre.ts migrate
node lyre.ts db:seed
node lyre.ts route:list
node lyre.ts tinker
```

Every command accepts `--json`, for scripts and AI agents.

## Coming next

Events, Redis, cache and queues come next (v0.6), then mail, notifications and storage (v0.7). This is the target design for queued jobs:

```ts
// app/Jobs/SendWelcomeEmail.ts
import { Job } from '@amphion/queue'
import { Mail } from '@amphion/mail'
import WelcomeMail from '#app/Mail/WelcomeMail.ts'
import User from '#app/Models/User.ts'

export default class SendWelcomeEmail extends Job {
  static tries = 3
  static backoff = [10, 60, 300]

  userId: number

  constructor(userId: number) {
    super()
    this.userId = userId
  }

  async handle() {
    const user = await User.findOrFail(this.userId)
    await Mail.to(user.email).send(new WelcomeMail(user))
  }
}

// Anywhere in your app:
await dispatch(new SendWelcomeEmail(user.id)).onQueue('mail').delay('5m')
```

## Project structure

```text
my-app/
  app/
    Http/Controllers/  Http/Middleware/  Http/Requests/
    Models/  Policies/  Providers/  Jobs/  Events/  Listeners/
    Mail/  Notifications/  Console/Commands/  Exceptions/
  bootstrap/app.ts
  config/
  database/migrations/  database/seeders/  database/factories/
  resources/views/  resources/js/  resources/css/
  routes/web.ts  routes/api.ts  routes/console.ts  routes/channels.ts
  storage/
  tests/Feature/  tests/Unit/
  .env
  lyre.ts               # the CLI, like Laravel's artisan
  server.ts
```

## Features

| Area | Features | Status |
| --- | --- | --- |
| Core | Service container, service providers, typed config and env, request context | Available |
| HTTP | Router with named routes, groups, resources and model binding, middleware, controllers, cookies, signed URLs, CORS, security headers | Available |
| Validation | Form Requests, Laravel's rules as typed schemas (own validator since v0.4), Standard Schema support | Available (v0.4) |
| CLI | Generators, `tinker`, route list, migrations, seeders | Available |
| Database | PostgreSQL, MySQL, SQLite; query builder, transactions, migrations, seeders, pagination | Available (v0.2) |
| ORM | Eloquent-style models, relations, eager loading, casts, scopes, soft deletes, events, factories, API resources | Available (v0.2) |
| Security | Sessions, CSRF, hashing, auth guards, API tokens, password reset, email verification, 2FA, passkeys, social login, gates and policies, rate limiting | Available (v0.3) |
| Frontend | React pages through Inertia with server-side rendering, Vite integration, localization | Available (v0.5) |
| Services | Events, Redis, cache, queues, scheduler, logging | Planned (v0.6) |
| Messaging and files | Mail, notifications, file storage, HTTP client | Planned (v0.7) |
| Realtime | Broadcasting with a Pusher-compatible WebSocket server (works with Laravel Echo) | Planned (v0.8) |
| Testing | In-process HTTP testing, database refresh, fakes for mail, queues, events and storage | Planned (v0.8) |

## Roadmap

| Release | Scope | Status |
| --- | --- | --- |
| v0.1 | Core kernel, HTTP layer, CLI | Released |
| v0.2 | Database, migrations and the ORM | Released |
| v0.3 | Security, sessions and authentication | Released |
| v0.4 | Amphion's own validator and development error page | Released |
| v0.5 | Frontend: Inertia and React, Vite, localization | Released |
| v0.6 | Events, Redis, cache, queues, scheduler, logging | Next |
| v0.7 | Mail, notifications, file storage, HTTP client | Planned |
| v0.8 | Testing toolkit, realtime, developer experience, AI tooling, Docker environment | Planned |
| v0.9 public beta | Installer with starter kits, full documentation | Planned |
| v1.0 | Stable release, after the public beta | Planned |

Releases up to v0.8 are alpha: any of them may change APIs. The public beta is feature-complete for 1.0, and only fixes follow it.

## Coming from Laravel

| Laravel | Amphion |
| --- | --- |
| `php artisan make:model Post -mf` | `node lyre.ts make:model Post -mf` |
| `Route::get()` | `Route.get()` |
| `User::where('active', 1)->get()` | `await User.where('active', true).get()` |
| `$post->comments()->create([...])` | `await post.comments().create({ ... })` |
| `$post->author` (loads on access) | `post.getRelation('author')` (after `with()` or `load()`) |
| `public function show(Post $post)` | `static methods = { show: [Post] }`, then `show(ctx, post)` |
| `DB::transaction(function () { ... })` | `await DB.transaction(async () => { ... })` |
| `$request->validated()` | `await request.validated()` |
| `Auth::user()` | `await auth.user()` |
| `Auth::attempt($credentials)` | `await auth.attempt(credentials)` |
| `$this->authorize('update', $post)` | `await ctx.authorize('update', post)` |
| `Hash::make($password)` | `await Hash.make(password)` |
| `$user->createToken('cli')` (Sanctum) | `await user.createToken('cli')` |
| `now()->addDays(3)` (Carbon) | `Temporal.Now.instant().add({ hours: 72 })` |
| `.env` + `config()` | `.env` + typed `config()` |

The biggest difference: database calls (and later cache and queue calls) are asynchronous in Node.js, so they need `await`. The [guides](docs/guide) explain each difference from Laravel where it comes up.

## Security

Security is a core feature of Amphion, not an add-on. If you find a security vulnerability, **please do not open a public issue.** Report it privately through [GitHub Security Advisories](../../security/advisories/new) on this repository. You will get a response as quickly as possible, and the fix will be credited to you if you wish.

## Contributing

Amphion is not accepting outside contributions yet, while the core design is still settling. Issues with feedback, ideas and bug reports are welcome. Contribution guidelines will be published before the first public beta.

## License

Amphion is open-source software licensed under the [MIT license](LICENSE).

Copyright (c) 2026 Nima Sayadi

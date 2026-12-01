# Tinker

`tinker` opens a REPL with your app booted, like Laravel's Tinker. Use it to try code against your real services and config:

```bash
node lyre.ts tinker
```

```text
Amphion Tinker (Node 26.13.1). Type .exit or press Ctrl+D to quit.
In scope: app, config, resolve, Str, Arr, collect, route, url
> config('app.name')
'Amphion Playground'
> const { default: Greeter } = await import('#app/Services/Greeter.ts')
> resolve(Greeter).greetPerson('Ann')
'Hello, Ann!'
> route('posts.show', { post: 1 })
'http://localhost:3000/api/posts/1'
```

(`route()` uses `APP_URL` for the host, since there is no request.)

## What is in scope

- `app`, the application, and the helpers `config`, `resolve`, `Str`, `Arr` and `collect`.
- `route` and `url`, when `@amphion/http` is installed.
- Every default export in `app/Models`, by file name (`User` for `app/Models/User.ts`).

Import anything else with `await import('#app/...')`, as above.

## TypeScript and await

- **Top-level `await`** works: `await Promise.all([...])`.
- **TypeScript.** Type annotations are stripped before your code runs, the same way Node runs `.ts` files, so you can paste typed code such as `const n: number = 1`.
- **History** is kept in `storage/framework/.tinker_history`.

## The app is started

`tinker` runs the providers' `ready()` hooks, like a server. When you leave, the app terminates cleanly and every provider's `shutdown()` runs. Be careful: everything you run works on your real database and services.

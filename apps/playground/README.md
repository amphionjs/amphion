# Playground

A real Amphion app used to try every feature by hand while the framework is built. It is private and never published.

First copy `.env.example` to `.env` and set `APP_KEY` (the command is in the file). The smoke test makes its own key.

```bash
pnpm --filter playground dev     # run with file watching; packages resolve from their TypeScript source
pnpm --filter playground smoke   # boot, request the routes, check the answers, shut down, check Ctrl+C
```

The `--conditions=amphion-source` flag makes `@amphion/*` imports load each package's `src/*.ts` directly, so you never need to rebuild a package to see a change here. `pnpm --filter playground start` runs against the built `dist/` instead (run `pnpm build` first).

## Layout

It follows the app skeleton from the plan:

| Path | What it shows |
| --- | --- |
| `bootstrap/app.ts` | Builds the `Application` (Laravel 11 style), with `withRouting()` |
| `bootstrap/providers.ts` | The provider list: `EncryptionServiceProvider`, `HttpServiceProvider`, `AppServiceProvider` |
| `bootstrap/env.ts` | Typed, validated environment variables (copy `.env.example` to `.env` to change them) |
| `config/app.ts` | A config file built from the env, including `key` and `previousKeys` for encryption |
| `types/config.ts` | Types the `config('app.name')` paths |
| `app/Providers/AppServiceProvider.ts` | Registers services; logs on shutdown |
| `app/Services/Greeter.ts` | Constructor injection with `static inject` |
| `app/Http/Controllers/GreetingController.ts` | A controller resolved per request, with an injected service |
| `routes/web.ts` | Browser routes: `/`, `/hello`, `/greet/{name}`, `/visits` (an encrypted cookie) and a signed unsubscribe link |
| `routes/api.ts` | API routes under `/api`: `/api/status` and the posts JSON API (`Route.apiResource`, with `{post}` bound to the record) |
| `app/Http/Controllers/PostsController.ts` | A resource controller with Form Requests injected through `static methods` |
| `app/Http/Requests/` | `StorePostRequest` and `UpdatePostRequest` (VineJS rules) |
| `app/Services/PostRepository.ts` | Posts in memory, until the ORM exists (Phase 4) |
| `tests/api.test.ts` | The Phase 2 exit check: the CRUD API in production mode, with validation errors, named routes and error pages (run by `pnpm test`) |
| `server.ts` | Boots the app and serves it with `HttpServer` from `@amphion/http` |

The health route `/up` comes from `withRouting({ health: '/up' })`.

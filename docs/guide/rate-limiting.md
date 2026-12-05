# Rate limiting

`@amphion/http` limits how often a client may do something, like Laravel's `RateLimiter`: log in, call an API, send a message. Counters live in fixed windows ("5 attempts a minute").

## Limiting routes

The `throttle` middleware takes a number of requests and a window in minutes:

```ts
import { Route } from '@amphion/http'

Route.get('/api/search', () => 'results').middleware('throttle:60,1')
```

It counts per logged-in user, or per IP for guests.

For anything more specific, define a named limiter in a service provider's `boot()` and use its name:

```ts
import { Limit, RateLimiter, Route } from '@amphion/http'

RateLimiter.for('login', (ctx) => [
  Limit.perMinute(500),
  Limit.perMinute(5).by(`${String(ctx.request.input('email', '')).toLowerCase()}|${ctx.request.ip()}`),
])

Route.post('/login', () => 'ok').middleware('throttle:login')
```

- **Limits:** `Limit.perSecond(n)`, `perMinute(n)`, `perMinutes(minutes, n)`, `perHour(n)`, `perDay(n)`, and `Limit.none()` (no limit).
- **Keys:** `by(key)` keeps a counter per key. Without it, every request shares one counter. Normalise what users type (lower-case an email), or each spelling gets its own counter.
- **Several limits:** a callback may return a list; every limit applies.

Responses carry `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Over the limit, the client gets 429 `E_TOO_MANY_REQUESTS` ("Too Many Attempts.") with `Retry-After`. To answer differently, use `Limit.perMinute(5).response((ctx, headers) => ...)`.

::: info Different from Laravel
Laravel checks the counter and then increments it, so many requests sent at the same moment can all pass. Amphion increments first, in one atomic step, and then compares. When 25 login attempts arrive at once with a limit of 5, exactly 5 get through.
:::

## Limiting anything

```ts
import { RateLimiter } from '@amphion/http'

export async function sendMessage(userId: number, send: () => Promise<void>) {
  const sent = await RateLimiter.attempt(`send-message:${userId}`, 5, send, 60)
  if (sent === false) {
    return `Too many messages. Try again in ${await RateLimiter.availableIn(`send-message:${userId}`)} seconds.`
  }
  return 'Sent!'
}
```

The other methods:
- `hit(key, decaySeconds)` counts an attempt, and `attempts(key)` reads the count;
- `tooManyAttempts(key, max)` and `remaining(key, max)` compare it with a maximum;
- `availableIn(key)` is the seconds until the window resets;
- `clear(key)` resets it.

Every method returns a promise, because a shared store lives in a database.

## Stores

By default the counters live in the process's memory. That is enough for one process; with several processes or servers, each would count on its own. Use the `database` store to share the counters:

```bash
node lyre.ts make:rate-limit-table
node lyre.ts migrate
```

```ts
// config/http.ts
import { defineHttpConfig } from '@amphion/http'

export default defineHttpConfig({
  rateLimiter: { store: 'database' },
})
```

It needs `@amphion/database`. Each hit is a single upsert, and keys are stored as SHA-256 digests. A Redis store arrives with the cache in Phase 7. A custom store implements `RateLimiterStore` and is passed to `RateLimiter.useStore()`.

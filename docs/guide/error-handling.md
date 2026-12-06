# Error handling

When a route or middleware throws, the exception handler turns the error into a response and reports it if it is worth logging. The defaults are safe for production; `withExceptions()` changes them.

## What the user sees

- **Status.** The error's `status` from 400 to 599 sets the response status. This covers an `Exception` from core, an [`HttpException`](./responses#aborting), or any object with a numeric `status`. Anything else is a 500.
- **JSON clients.** Clients that expect JSON (`request.expectsJson()`) get `{ "message": "...", "code": "E_..." }`.
- **Browsers.** Browsers get a small HTML page. Its strict Content Security Policy allows nothing but its own styles.
- **500 errors.** A 500 hides its message and stack trace. It shows `Server Error` and the request id, which matches the `X-Request-Id` header and the log line, so a user can quote it to support.

### The development error page

With `app.debug` set to `true` outside `production`, a 500 in the browser shows Amphion's error page:
- the error's class, message and code, and the fix hint of Amphion's errors;
- the stack, with the source code around each frame of your app (framework and Node frames are folded away), and each `cause`;
- the request: method, URL, route, route parameters, query and headers;
- the environment, Node and Amphion versions;
- a **Copy as Markdown** button, to paste the error into an issue or an AI agent.

JSON clients get the message, the exception name and the stack.

```ts
// config/app.ts
import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  debug: env.get('APP_DEBUG'), // Env.boolean().default(false) in bootstrap/env.ts
})
```

`app.debug` is ignored in `production`, so a debug flag left on cannot expose stack traces there.

- **Secrets.** Headers, query parameters and route parameters whose names look secret (`Authorization`, `Cookie`, anything with `key`, `token`, `secret`, `password`, `session` and similar) are shown as `[redacted]` on the page and in the Markdown.
- **CSP.** The page runs under a Content Security Policy with a per-response nonce, so only its own script and styles load. It has no inline event handlers.
- **No dependency.** The page is Amphion's own code.

## Reporting

Only 5xx errors are reported. They are written to stderr as one entry: the request id, the method and the path, then the stack and each `cause`.

```text
Unhandled error [request 0b6f…] POST /orders
Error: insert failed
    at OrdersController.store (…)
Caused by: Error: connection reset
```

Only the message and the stack are printed. Other properties of the error are never printed, so a library error that carries a request config with an `Authorization` header cannot leak it into the log. The `@amphion/logger` package will take over this output later.

## Configuring the handler

Use `withExceptions()` in `bootstrap/app.ts`, as in Laravel 11:

```ts
// bootstrap/app.ts
import { Application } from '@amphion/core'
import PaymentDeclined from '#app/Exceptions/PaymentDeclined.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({ web: () => import('#routes/web.ts'), api: () => import('#routes/api.ts') })
  .withExceptions((exceptions) => {
    exceptions.dontReport(PaymentDeclined)
    exceptions.report(PaymentDeclined, (error) => {
      // send to an error tracker; return false to skip the default log line
    })
    exceptions.render(PaymentDeclined, (error, { response }) =>
      response.status(402).json({ message: error.message }),
    )
    exceptions.shouldRenderJsonWhen((ctx) => ctx.request.is('api/*'))
  })
  .create()
```

| Method | Meaning |
| --- | --- |
| `dontReport(...classes)` | Never report errors of these classes |
| `report(Class?, callback)` | Report errors (of one class) your way. Return `false` to stop the default log line |
| `render(Class?, callback)` | Render errors (of one class) your way. Return a value to send it (a string as HTML, an object as JSON), return `ctx.response` after changing it, or return `undefined` to let the default rendering run |
| `shouldRenderJsonWhen(callback)` | Decide when errors render as JSON. API routes usually want JSON even without an `Accept` header |

Classes are matched with `instanceof`, because Node cannot read the parameter types that Laravel uses for this.

### Exceptions that render themselves

An exception can define `render(ctx)` and `report()`, as in Laravel. They are not declared on the base class, so no `override` is needed:

```ts
// app/Exceptions/PaymentDeclined.ts
import { Exception } from '@amphion/core'
import type { HttpContext } from '@amphion/http'

export default class PaymentDeclined extends Exception {
  static override status = 402
  static override code: string | undefined = 'E_PAYMENT_DECLINED'

  render({ response }: HttpContext) {
    response.status(402).json({ message: this.message, retry: true })
  }

  report() {
    return false // report it the default way too
  }
}
```

`report()` handles the reporting itself, unless it returns `false`.

### Your own handler class

For bigger changes, extend `ExceptionHandler` and bind your class in a provider. `withExceptions()` still applies to it:

```ts
// app/Exceptions/Handler.ts
import { ExceptionHandler, type HttpContext } from '@amphion/http'

export default class Handler extends ExceptionHandler {
  override async render(error: unknown, ctx: HttpContext) {
    ctx.response.header('x-error', 'yes')
    await super.render(error, ctx)
  }
}
```

```ts
// app/Providers/AppServiceProvider.ts
import { ServiceProvider } from '@amphion/core'
import { ExceptionHandler } from '@amphion/http'
import Handler from '#app/Exceptions/Handler.ts'

export default class AppServiceProvider extends ServiceProvider {
  register() {
    this.app.singleton(ExceptionHandler, Handler)
  }
}
```

## Errors inside middleware

An error is rendered at the layer that threw it. Every outer middleware still runs its code after `await next()`, so security headers, CORS headers and cookies set before the error stay on the error response.

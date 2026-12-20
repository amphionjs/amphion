# @amphion/http

HTTP server, router, Request, Response, middleware pipeline and exception handler, with Laravel's API on top of `node:http`.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: alpha (v0.5).** Released since v0.1. v0.5: static files from `public/` (`ServeStaticFiles`, with ETags and immutable caching under `/build/`), a CSP nonce per response that `SecurityHeaders` adds to the policy, the escaping `html` template, `Responsable` return values, `request.getPreferredLanguage()`, and a faster shutdown with keep-alive connections.

```ts
// routes/web.ts
import { Route } from '@amphion/http'
import UsersController from '#app/Http/Controllers/UsersController.ts'

Route.get('/', () => 'Hello')
Route.get('/users/{id}', [UsersController, 'show']).name('users.show').whereNumber('id')
Route.group({ prefix: '/admin', middleware: ['auth'], name: 'admin.' }, () => {
  Route.resource('posts', PostsController)
})
```

Cookies are encrypted by default, signed URLs come with a `signed` middleware, and CORS (closed by default) and security headers run on every request.

See the guide: [routing](https://github.com/amphionjs/amphion/blob/master/docs/guide/routing.md), [middleware](https://github.com/amphionjs/amphion/blob/master/docs/guide/middleware.md), [controllers](https://github.com/amphionjs/amphion/blob/master/docs/guide/controllers.md), [requests](https://github.com/amphionjs/amphion/blob/master/docs/guide/requests.md), [responses](https://github.com/amphionjs/amphion/blob/master/docs/guide/responses.md), [URL generation](https://github.com/amphionjs/amphion/blob/master/docs/guide/urls.md), [error handling](https://github.com/amphionjs/amphion/blob/master/docs/guide/error-handling.md) and [CORS and security headers](https://github.com/amphionjs/amphion/blob/master/docs/guide/security-headers.md).

## Dependencies

Parsers are bought, not written: [find-my-way](https://github.com/delvedor/find-my-way) (route matching), [qs](https://github.com/ljharb/qs) (nested fields), [@fastify/busboy](https://github.com/fastify/busboy) (multipart), [secure-json-parse](https://github.com/fastify/secure-json-parse) (JSON without prototype poisoning), [negotiator](https://github.com/jshttp/negotiator) (content negotiation), [mime-types](https://github.com/jshttp/mime-types) and [cookie](https://github.com/jshttp/cookie). The development error page is Amphion's own.

## License

MIT

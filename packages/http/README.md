# @amphion/http

HTTP server, router, Request, Response, middleware pipeline and exception handler, with Laravel's API on top of `node:http`.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: pre-alpha.** Built in Phase 2, released with v0.1.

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

See the guide: [routing](https://github.com/amphionjs/amphion/blob/master/docs/guide/routing.md), [middleware](https://github.com/amphionjs/amphion/blob/master/docs/guide/middleware.md), [controllers](https://github.com/amphionjs/amphion/blob/master/docs/guide/controllers.md), [requests](https://github.com/amphionjs/amphion/blob/master/docs/guide/requests.md), [responses](https://github.com/amphionjs/amphion/blob/master/docs/guide/responses.md) and [URL generation](https://github.com/amphionjs/amphion/blob/master/docs/guide/urls.md).

## Dependencies

Parsers are bought, not written: [find-my-way](https://github.com/delvedor/find-my-way) (route matching), [qs](https://github.com/ljharb/qs) (nested fields), [@fastify/busboy](https://github.com/fastify/busboy) (multipart), [secure-json-parse](https://github.com/fastify/secure-json-parse) (JSON without prototype poisoning), [negotiator](https://github.com/jshttp/negotiator) (content negotiation) and [mime-types](https://github.com/jshttp/mime-types).

## License

MIT

# Controllers

Controllers group related request handling into a class. They live in `app/Http/Controllers`. Generate one with `node lyre.ts make:controller Users` (add `--resource`, `--api` or `--invokable` for the shapes below).

```ts
// app/Http/Controllers/UsersController.ts
import type { HttpContext } from '@amphion/http'
import UserService from '#app/Services/UserService.ts'

export default class UsersController {
  static inject = [UserService] as const

  users: UserService

  constructor(users: UserService) {
    this.users = users
  }

  async show({ params }: HttpContext) {
    return this.users.find(params.id)
  }
}
```

```ts
// routes/web.ts
import { Route } from '@amphion/http'
import UsersController from '#app/Http/Controllers/UsersController.ts'

Route.get('/users/{id}', [UsersController, 'show'])
```

The method name is type-checked: `[UsersController, 'shwo']` is a compile error. If the method does not exist, boot also fails with `E_INVALID_ROUTE`.

## Dependency injection

A controller is resolved from the [container](./container) for each request, so constructor dependencies come from `static inject`. Request-scoped services, such as `HttpContext` and `Request`, can be injected too.

The action receives the `HttpContext` first. List more method dependencies in `static methods`; they are passed after the context:

```ts
import type { HttpContext } from '@amphion/http'
import PdfRenderer from '#app/Services/PdfRenderer.ts'

export default class ReportsController {
  static methods = { download: [PdfRenderer] } as const

  async download({ response }: HttpContext, pdf: PdfRenderer) {
    response.header('content-type', 'application/pdf').send(await pdf.render())
  }
}
```

In app code, `resolve()` also works, in fields and default parameters:

```ts
import { resolve } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import PdfRenderer from '#app/Services/PdfRenderer.ts'
import UserService from '#app/Services/UserService.ts'

export default class ReportsController {
  users = resolve(UserService)

  async download({ response }: HttpContext, pdf = resolve(PdfRenderer)) {
    response.header('content-type', 'application/pdf').send(await pdf.render())
  }
}
```

Both styles work, and a controller can mix them.

## Single-action controllers

A class with a `handle()` method can be the whole action, like Laravel's `__invoke`:

```ts
// app/Http/Controllers/PublishPost.ts
import type { HttpContext } from '@amphion/http'

export default class PublishPost {
  async handle({ params }: HttpContext) {
    return { published: params.post }
  }
}
```

```ts
Route.post('/posts/{post}/publish', PublishPost)
```

## Resource controllers

A resource controller has the seven REST actions. `Route.resource()` wires them up; see [routing](./routing#resource-controllers).

```ts
import type { HttpContext } from '@amphion/http'

export default class PhotosController {
  index() {}                                // GET    /photos
  create() {}                               // GET    /photos/create
  store({ request }: HttpContext) {}        // POST   /photos
  show({ params }: HttpContext) {}          // GET    /photos/{photo}
  edit({ params }: HttpContext) {}          // GET    /photos/{photo}/edit
  update({ params }: HttpContext) {}        // PUT    /photos/{photo}
  destroy({ params }: HttpContext) {}       // DELETE /photos/{photo}
}
```

API controllers leave out `create` and `edit`, and use `Route.apiResource()`.

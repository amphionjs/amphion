# @amphion/validator

Form Requests and request validation on [VineJS](https://vinejs.dev), with [Standard Schema](https://standardschema.dev) support (Zod, Valibot, ...).

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: pre-alpha (v0.3).** Released since v0.1. v0.3: failed validation on web routes redirects back with the errors and the input (with `@amphion/session`), and Form Requests take `redirect`, `redirectRoute` and `errorBag`.

```ts
import { FormRequest, vine } from '@amphion/validator'

export default class StorePostRequest extends FormRequest {
  rules() {
    return vine.object({
      title: vine.string().trim().minLength(3),
      body: vine.string().minLength(10),
    })
  }
}

// In a controller action: const data = await request.validated()
// Inline: const data = await ctx.request.validate(vine.object({ email: vine.string().email() }))
```

Invalid input answers `422` with Laravel's `{ message, errors }` shape. See the [validation guide](https://github.com/amphionjs/amphion/blob/master/docs/guide/validation.md).

## License

MIT

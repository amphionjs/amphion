# Validation

`@amphion/validator` validates request input with [VineJS](https://vinejs.dev), as Laravel validates with its rule strings. VineJS compiles schemas into fast validators, infers the output type, and handles HTML form quirks: `'on'` and `'1'` are `true`, and numeric strings become numbers. Any [Standard Schema](https://standardschema.dev) validator, such as Zod or Valibot, works too.

## Validating in a route

`request.validate()` validates the query string, the body and the uploaded files together. It returns the typed output:

```ts
import { Route } from '@amphion/http'
import { vine } from '@amphion/validator'

Route.post('/newsletter', async ({ request }) => {
  const { email } = await request.validate(vine.object({ email: vine.string().email() }))
  return { subscribed: email }
})
```

Importing anything from `@amphion/validator` adds `request.validate()` to the request.

## Form Requests

A Form Request keeps the rules and the authorization for one action in its own class, in `app/Http/Requests`:

```ts
// app/Http/Requests/StorePostRequest.ts
import { FormRequest, vine } from '@amphion/validator'

export default class StorePostRequest extends FormRequest {
  authorize() {
    return this.request.header('x-role') === 'editor'
  }

  rules() {
    return vine.object({
      title: vine.string().trim().minLength(3).maxLength(120),
      body: vine.string().minLength(10),
      published: vine.boolean().optional(),
    })
  }
}
```

Inject it into the action with `static methods`, or with `resolve()` as a default parameter, then call `validated()`:

```ts
// app/Http/Controllers/PostsController.ts
import type { HttpContext } from '@amphion/http'
import StorePostRequest from '#app/Http/Requests/StorePostRequest.ts'

export default class PostsController {
  static methods = { store: [StorePostRequest] } as const

  async store({ response }: HttpContext, request: StorePostRequest) {
    const data = await request.validated() // { title: string; body: string; published?: boolean }
    response.status(201).json(data)
  }
}
```

`validated()` runs `authorize()` first. If it returns `false`, the request gets `403 E_UNAUTHORIZED_ACTION`. It then validates `data()` against `rules()` and returns the typed output. The result is kept, so calling it twice validates once.

::: info Different from Laravel
Laravel validates a Form Request as soon as the controller is resolved, before the action runs. Amphion validates when you call `validated()`, because the container builds objects synchronously and reading the body is asynchronous. An action that never calls `validated()` is not validated.
:::

| Member | Meaning |
| --- | --- |
| `rules()` | Required. A VineJS schema, a compiled VineJS validator, or any Standard Schema validator. Runs for each request, so it may depend on it |
| `authorize()` | Optional. Return `false` (or a promise of it) to refuse the request |
| `messages()` | Optional. Custom messages by rule (`required`) or by field and rule (`title.minLength`), for VineJS rules |
| `attributes()` | Optional. Readable field names for messages: `{ published_at: 'publish date' }` |
| `data()` | The data to validate. Default: `request.all()` (input and files) |
| `redirect`, `redirectRoute` | Optional fields. Where a browser goes after a failed validation (a path, or a route name), instead of back |
| `errorBag` | Optional field. The [error bag](./session#validation-errors-and-old-input) the messages are flashed under, for pages with several forms |
| `request`, `params`, `ctx` | The current request, its route parameters and its context |

The optional methods are written without `override`. A Form Request is built for each request, so it can also inject request-scoped services.

`rules()` is compiled for each request, which takes about 10 µs. For rules that never change, compile them once at module level with `vine.compile(...)` and return that instead. Validating then takes about 0.3 µs.

## Validation errors

Invalid input throws `ValidationException` (`E_VALIDATION_ERROR`, 422), which renders itself. JSON clients get Laravel's shape:

```json
{
  "message": "The title field must have at least 3 characters (and 1 more error)",
  "errors": {
    "title": ["The title field must have at least 3 characters"],
    "body": ["The body field must be defined"]
  }
}
```

Nested fields use dot paths: `items.0.name`. Whether the response is JSON follows the exception handler's rule (`expectsJson()`, or your `shouldRenderJsonWhen()`).

On routes with a [session](./session) (the `web` group), browsers are redirected back to the form with the errors and the old input, as in Laravel; passwords are never flashed back. Without a session, browsers get a page that lists the errors.

## Empty fields and whitespace

As in Laravel, input is cleaned before validation:
- strings are trimmed, except password fields;
- empty strings become `null`.

So an empty form field counts as missing: a required field fails, and an optional field is left out of the output. See `input` in [requests](./requests#limits) to change this.

## Standard Schema

`rules()` and `request.validate()` accept any Standard Schema validator. Error messages come from that library:

<!-- fragment -->
```ts
import { z } from 'zod'

const data = await request.validate(z.object({ email: z.string().email() }))
```

## Errors

| Code | Meaning |
| --- | --- |
| `E_VALIDATION_ERROR` | 422: the input failed validation; `errors` lists the messages by field |
| `E_UNAUTHORIZED_ACTION` | 403: a Form Request's `authorize()` returned `false` |

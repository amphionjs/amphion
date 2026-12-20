# Validation

`@amphion/validator` validates request input with Laravel's rules, written as typed schemas:

```ts
import { v } from '@amphion/validator'

const rules = v.object({
  email: v.string().email().max(255).unique('users'),
  password: v.string().min(8).confirmed(),
  age: v.integer().min(18).nullable(),
})
```

The rule names and their meaning are Laravel's: a field is required unless you say otherwise, `max(255)` counts characters for text and compares the value for numbers, and the messages are Laravel's English messages. The schema also gives the output its type: after validation, `email` is a `string` and `age` is a `number | null`, with nothing to declare twice. A misspelt rule is a compile error.

Amphion's validator has no dependencies. Any [Standard Schema](https://standardschema.dev) validator, such as Zod or Valibot, works too, and Amphion schemas are Standard Schema validators themselves, so form libraries and tRPC accept them.

## Validating in a route

`request.validate()` validates the query string, the body and the uploaded files together. It returns the typed output:

```ts
import { Route } from '@amphion/http'
import { v } from '@amphion/validator'

Route.post('/newsletter', async ({ request }) => {
  const { email } = await request.validate(v.object({ email: v.string().email() }))
  return { subscribed: email }
})
```

Importing anything from `@amphion/validator` adds `request.validate()` to the request. Outside a request, `validate(schema, data)` does the same with any data.

## Form Requests

A Form Request keeps the rules and the authorization for one action in its own class, in `app/Http/Requests`. Generate one with `node lyre.ts make:request StorePostRequest`:

```ts
// app/Http/Requests/StorePostRequest.ts
import { FormRequest, v } from '@amphion/validator'

export default class StorePostRequest extends FormRequest {
  authorize() {
    return this.request.header('x-role') === 'editor'
  }

  rules() {
    return v.object({
      title: v.string().min(3).max(120),
      body: v.string().min(10),
      published: v.boolean().sometimes(),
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
| `rules()` | Required. An Amphion schema or any Standard Schema validator. Runs for each request, so it may depend on it |
| `authorize()` | Optional. Return `false` (or a promise of it) to refuse the request |
| `messages()` | Optional. Custom messages by rule (`required`), by field and rule (`title.min`), or with `*` for list items (`items.*.name.required`) |
| `attributes()` | Optional. Readable field names for messages: `{ published_at: 'publish date' }` |
| `data()` | The data to validate. Default: `request.all()` (input and files) |
| `redirect`, `redirectRoute` | Optional fields. Where a browser goes after a failed validation (a path, or a route name), instead of back |
| `errorBag` | Optional field. The [error bag](./session#validation-errors-and-old-input) the messages are flashed under, for pages with several forms |
| `request`, `params`, `ctx` | The current request, its route parameters and its context |

The optional methods are written without `override`. A Form Request is built for each request, so it can also inject request-scoped services, and `rules()` can use them: `v.string().unique('users', { ignore: this.params.id })`.

## Required, nullable and sometimes

Every field is **required** by default, like Laravel's `required` rule: a missing key, `null`, blank text and an empty list fail with "The title field is required."

| Method | Meaning | Output type |
| --- | --- | --- |
| (none) | Required | `T` |
| `.nullable()` | `null` is allowed; the other rules are skipped for it | `T \| null` |
| `.sometimes()` | The key may be missing; when present, the rules apply | `title?: T` |
| `.default(value)` | A missing key gets the value | `T` |
| `.requiredIf(other, value)` | Required when another field (a dot path) has the value, or one of a list | `title?: T` |
| `.requiredUnless(other, value)` | Required unless another field has the value | `title?: T` |
| `.requiredWith(...others)` | Required when any of the other fields is filled in | `title?: T` |
| `.requiredWithout(...others)` | Required when any of the other fields is empty | `title?: T` |
| `.prohibited()`, `.prohibitedIf()`, `.prohibitedUnless()` | The field must be missing or empty (always, or on a condition) | `title?: T` |

`sometimes()` does not allow `null`: combine it with `nullable()` for an optional field that a form may send empty. Fields without a schema are left out of the output, as Laravel's `validated()` returns only the fields that have rules.

## Empty fields and whitespace

As in Laravel, input is cleaned before validation:
- strings are trimmed, except password fields;
- empty strings become `null`.

So an empty form field counts as missing: a required field fails, a `nullable()` field becomes `null`. See `input` in [requests](./requests#limits) to change this.

## Types and conversions

HTML forms send text, so the schemas convert form values to the type they promise:

| Schema | Accepts | Output |
| --- | --- | --- |
| `v.string()` | text | `string` |
| `v.integer()` | whole numbers, and text such as `'42'` (Laravel's `integer`) | `number` |
| `v.number()` | numbers, and text such as `'4.5'` (Laravel's `numeric`) | `number` |
| `v.boolean()` | `true`, `false`, `1`, `0`, and the text `'1'`, `'0'`, `'true'`, `'false'`, `'on'`, `'off'`, `'yes'`, `'no'` | `boolean` |
| `v.date()` | `2026-12-06`, a `Date` or a Temporal value | `Temporal.PlainDate` |
| `v.datetime()` | ISO 8601 text (without an offset it is UTC, as `datetime-local` inputs send), a `Date` or a Temporal value | `Temporal.Instant` |
| `v.enum(['draft', 'published'])`, `v.enum(Status)` | one of the values (`'1'` matches `1`), or of a `const` object's values | the union of the values |
| `v.literal('post')` | exactly the value | `'post'` |
| `v.file()` | an uploaded file | `UploadedFile` |
| `v.array(item)` | a list; each item is validated with `item` | `T[]` |
| `v.object({ ... })` | an object with these fields | the fields' types |
| `v.record(values)` | an object with any keys | `Record<string, T>` |
| `v.union([a, b])` | the first schema whose rules pass (its async and custom rules run after the choice) | `A \| B` |
| `v.any()` | anything (only the presence rules apply) | `unknown` |

::: info Different from Laravel
Laravel's `boolean` rule accepts only `true`, `false`, `1` and `0`. Amphion also accepts what checkboxes send (`on`), because the output is a real boolean rather than the raw text.
:::

`trim()`, `toLowerCase()` and `toUpperCase()` change text before the rules that follow them, and `transform(fn)` changes the output and its type:

```ts
import { v } from '@amphion/validator'

const schema = v.object({
  email: v.string().toLowerCase().email(),
  tags: v.string().transform((text) => text.split(',')), // string[]
})
```

## Available rules

The rules have Laravel's names (in camel case) and messages. Size rules measure text in characters, numbers by value, lists by their number of items, and files in kilobytes.

**Text** (`v.string()`): `min(n)`, `max(n)`, `between(min, max)`, `size(n)`, `email()`, `url(...protocols)` (`http` and `https` by default), `uuid()`, `ulid()`, `alpha()`, `alphaNum()`, `alphaDash()`, `regex(pattern)`, `notRegex(pattern)`, `startsWith(...values)`, `endsWith(...values)`, `lowercase()`, `uppercase()`, `ip()`, `ipv4()`, `ipv6()`, `json()`, `hexColor()`, `digits(n)`, `digitsBetween(min, max)`, `unique(table)`, `exists(table)`.

**Numbers** (`v.integer()`, `v.number()`): `min(n)`, `max(n)`, `between(min, max)`, `size(n)`, `gt(x)`, `gte(x)`, `lt(x)`, `lte(x)` (a number, or another field's name), `multipleOf(n)`, `decimal(min, max?)`, `digits(n)`, `digitsBetween(min, max)`, `unique(table)`, `exists(table)`.

**Booleans**: `accepted()` (must be true: "I accept the terms"), `declined()`.

**Dates** (`v.date()`, `v.datetime()`): `after(target)`, `afterOrEqual(target)`, `before(target)`, `beforeOrEqual(target)`. The target is `'today'`, `'tomorrow'`, `'yesterday'`, `'now'`, a date (`'2026-01-01'` or a Temporal value), or another field's name: `v.date().afterOrEqual('starts_on')`. Keywords use UTC.

**Lists** (`v.array()`): `min(n)`, `max(n)`, `between(min, max)`, `size(n)`, `distinct()`.

**Files** (`v.file()`): `min(kb)`, `max(kb)`, `between(min, max)`, `size(kb)`, `mimes(...extensions)`, `mimetypes(...types)` (`'image/*'` works), `extensions(...extensions)`, `image()`, `dimensions({ minWidth, maxWidth, minHeight, maxHeight, width, height, ratio })`.

**Every schema**: `in(values)`, `notIn(values)`, `same(other)`, `different(other)`, `confirmed()` (a matching `<field>_confirmation` field, or the field you name), `rule(custom)`, `bail()`.

::: tip Files are checked by their content
`mimes()`, `mimetypes()`, `image()` and `dimensions()` read the file's first bytes instead of trusting the type the browser sent, so an HTML page renamed to `photo.png` fails `image()`. Types without a signature (CSV, plain text, JSON) fall back to the type the client sent. `image()` refuses SVG, which can carry scripts.
:::

### Database rules

`unique(table)` refuses a value that a row already has, and `exists(table)` requires one. The column is the field's own name unless you give it:

```ts
import { v } from '@amphion/validator'

const schema = v.object({
  email: v.string().email().unique('users'),
  owner_id: v.integer().exists('users', 'id'),
})

// When updating, ignore the user's own row; extra conditions too:
const update = (userId: number, teamId: number) =>
  v.object({
    email: v.string().unique('users', { ignore: userId, where: { team_id: teamId } }),
  })
```

| Option | Meaning |
| --- | --- |
| `column` | The column, when it differs from the field name (the second argument as text works too) |
| `connection` | The connection; `'pgsql.users'` as the table works too |
| `ignore`, `ignoreColumn` | `unique` only: a row to leave out, by `id` unless `ignoreColumn` says otherwise |
| `where` | Extra `column = value` conditions; `null` means `IS NULL` |

Database rules run after the field's other rules pass, so an invalid email never reaches the database, and their values always go through query bindings. They need `DatabaseServiceProvider` from `@amphion/database`; without it they throw `E_PRESENCE_VERIFIER_MISSING`.

## Custom rules

A closure gets the field's path, its value and a `fail` function, as in Laravel. It may be async, and it runs once the field's other rules pass:

```ts
import { v } from '@amphion/validator'

const schema = v.object({
  coupon: v.string().rule(async (attribute, value, fail) => {
    if (value === 'EXPIRED') fail('The {attribute} has expired.')
  }),
})
```

For a rule you use in several places, write a class with a `validate()` method. `node lyre.ts make:rule Uppercase` generates one in `app/Rules`:

```ts
// app/Rules/Uppercase.ts
import type { ValidationRule } from '@amphion/validator'

export default class Uppercase implements ValidationRule {
  validate(attribute: string, value: unknown, fail: (message: string) => void): void {
    if (String(value).toUpperCase() !== value) fail(`The ${attribute} must be uppercase.`)
  }
}
```

Use it with `v.string().rule(new Uppercase())`. To add a method to every schema of a kind, like Laravel's `Validator::extend()`, use `v.macro()` and declare its type:

```ts
import { StringSchema, v } from '@amphion/validator'

declare module '@amphion/validator' {
  interface StringSchema<O, P> {
    phone(): this
  }
}

v.macro(StringSchema, 'phone', function () {
  return this.regex(/^\+?[0-9 ]{7,20}$/)
})
```

## Messages

Each rule's message is Laravel's English one, under the same key as in Laravel's `lang/en/validation.php`: `required`, `email`, and per kind of value for size rules (`min.string`, `min.numeric`, `min.array`, `min.file`). Field names show with spaces instead of underscores (`published_at` → "published at"); list items show their path (`items.0.name`).

Change them per Form Request with `messages()` and `attributes()`, or per call:

```ts
import { v, validate } from '@amphion/validator'

await validate(v.object({ published_at: v.date() }), {}, {
  messages: { required: 'Please fill in the {attribute}.' },
  attributes: { published_at: 'publish date' },
})
```

Placeholders use braces: `{attribute}`, and the rule's values (`{min}`, `{max}`, `{other}`, `{values}`). Messages are translated with `@amphion/translation` ([Localization](./localization.md#validation-and-other-messages)).

## Validation errors

Invalid input throws `ValidationException` (`E_VALIDATION_ERROR`, 422), which renders itself. JSON clients get Laravel's shape:

```json
{
  "message": "The title field must be at least 3 characters. (and 1 more error)",
  "errors": {
    "title": ["The title field must be at least 3 characters."],
    "body": ["The body field is required."]
  }
}
```

Nested fields use dot paths: `items.0.name`. Every failed rule of a field is listed, as in Laravel; `bail()` stops at the first one. Whether the response is JSON follows the exception handler's rule (`expectsJson()`, or your `shouldRenderJsonWhen()`).

On routes with a [session](./session) (the `web` group), browsers are redirected back to the form with the errors and the old input, as in Laravel; passwords are never flashed back. Without a session, browsers get a page that lists the errors.

## Reusing schemas

Schemas never change: every method returns a new schema. So a schema can live in a module constant, be shared, and be extended without affecting the original:

```ts
import { v } from '@amphion/validator'

const name = v.string().max(255)
const schema = v.object({ first: name, last: name.nullable() })
```

## Standard Schema

`rules()` and `request.validate()` accept any Standard Schema validator. Error messages come from that library:

<!-- fragment -->
```ts
import { z } from 'zod'

const data = await request.validate(z.object({ email: z.string().email() }))
```

The other way round, every Amphion schema has a `~standard` property, so libraries that take Standard Schema validators take Amphion schemas.

## Errors

| Code | Meaning |
| --- | --- |
| `E_VALIDATION_ERROR` | 422: the input failed validation; `errors` lists the messages by field |
| `E_UNAUTHORIZED_ACTION` | 403: a Form Request's `authorize()` returned `false` |
| `E_PRESENCE_VERIFIER_MISSING` | `unique` or `exists` ran without `DatabaseServiceProvider` |

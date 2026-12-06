# @amphion/validator

Laravel's validation rules as typed fluent schemas, Form Requests and error bags, with [Standard Schema](https://standardschema.dev) support both ways (Zod, Valibot, ...). No dependencies besides the Standard Schema types and the Temporal polyfill for Node 24.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: alpha (v0.4).** Released since v0.1. v0.4: Amphion's own validator replaces VineJS, with Laravel's rules as typed fluent schemas (`v`), Laravel's messages, file rules that read the file's bytes, `unique` and `exists`, and custom rules. `vine` is no longer exported: use `v`.

```ts
import { FormRequest, v } from '@amphion/validator'

export default class StorePostRequest extends FormRequest {
  rules() {
    return v.object({
      title: v.string().min(3).max(120).unique('posts'),
      body: v.string().min(10),
      published: v.boolean().sometimes(),
    })
  }
}

// In a controller action: const data = await request.validated()
//   → { title: string; body: string; published?: boolean }
// Inline: const data = await ctx.request.validate(v.object({ email: v.string().email() }))
```

Fields are required by default, rules and messages are Laravel's, and invalid input answers `422` with Laravel's `{ message, errors }` shape. See the [validation guide](https://github.com/amphionjs/amphion/blob/master/docs/guide/validation.md).

## License

MIT

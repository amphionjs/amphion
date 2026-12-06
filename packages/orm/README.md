# @amphion/orm

Eloquent-style models for Amphion: casts, mass assignment protection, dirty tracking, events and observers, scopes, soft deletes, relations with eager loading, factories, API resources and route model binding.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { belongsTo, Model } from '@amphion/orm'
import User from '#app/Models/User.ts'

export default class Post extends Model {
  static fillable = ['title', 'body']
  declare id: number
  declare title: string

  author() {
    return belongsTo(this, User, 'user_id')
  }
}

const posts = await Post.with('author').latest().paginate()
```

Read the guide: [Eloquent ORM](https://github.com/amphionjs/amphion/blob/master/docs/guide/eloquent.md).

> **Status: pre-alpha (v0.3).** First released in v0.2. v0.3: the `hashed` cast, `whereKey()` and `syncOriginalAttribute()`.

## License

MIT

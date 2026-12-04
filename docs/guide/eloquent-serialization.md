# Serialization and API resources

## Models as JSON

A model becomes JSON with its attributes and its loaded relations. Returning it from a route sends that JSON:

```ts
// app/Models/User.ts
import { hasMany, Model } from '@amphion/orm'
import Post from '#app/Models/Post.ts'

export default class User extends Model {
  static hidden = ['password', 'remember_token'] // never in JSON
  static appends = ['is_admin'] // accessors to include

  declare id: number
  declare name: string
  declare role: string

  get is_admin() {
    return this.role === 'admin'
  }

  posts() {
    return hasMany(this, Post)
  }
}
```

```ts
import User from '#app/Models/User.ts'

const user = await User.with('posts').findOrFail(1)
JSON.stringify(user) // {"id":1,"name":"Ada","role":"admin","is_admin":true,"posts":[...]}
user.toArray() // the same, as a plain object

user.makeVisible('password').toArray() // shows a hidden attribute, for this model only
user.makeHidden('role').toArray()
user.append('is_admin')
```

`static visible = ['id', 'name']` lists the only attributes to show. Relations are named in snake case (`blogPosts` → `blog_posts`), dates are ISO 8601 strings, and collections and paginators of models serialize each model the same way.

## API resources

An API resource shapes a model into the JSON your API returns, independent of the table's columns, like Laravel's:

```ts
// app/Http/Resources/UserResource.ts
import { JsonResource } from '@amphion/orm'
import type User from '#app/Models/User.ts'

export default class UserResource extends JsonResource<User> {
  toArray() {
    return {
      id: this.resource.id,
      name: this.resource.name,
      admin: this.when(this.resource.is_admin, true),
      posts: this.whenLoaded('posts'),
    }
  }
}
```

```ts
import type { HttpContext } from '@amphion/http'
import UserResource from '#app/Http/Resources/UserResource.ts'
import User from '#app/Models/User.ts'

export default class UsersController {
  async show({ params }: HttpContext) {
    return UserResource.make(await User.findOrFail(params.id))
    // { "data": { "id": 1, "name": "Ada", "posts": [...] } }
  }

  async index(_ctx: HttpContext) {
    return UserResource.collection(await User.query().paginate())
    // { "data": [...], "links": { "first", "last", "prev", "next" }, "meta": { "current_page", ... } }
  }
}
```

- `when(condition, value)`: the key only when the condition holds. `whenNotNull(value)` and `whenLoaded('relation')` work the same way, and `whenLoaded('posts', () => PostResource.collection(...))` shapes a loaded relation.
- `additional({ meta: ... })`: extra top-level keys. A `with()` method on the resource adds them to every response.
- **Wrapping.** The top-level JSON is wrapped in `data`. `static wrap = null` on a resource class, or `JsonResource.withoutWrapping()`, turns it off. A resource nested in another is never wrapped.
- **No `toArray()`.** A resource without one uses the model's own JSON, with `hidden` respected.

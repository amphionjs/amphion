# Eloquent relationships

Relationships are methods on the model that return a relation, as in Laravel:

```ts
// app/Models/User.ts
import { belongsToMany, hasMany, hasOne, Model } from '@amphion/orm'
import Phone from '#app/Models/Phone.ts'
import Post from '#app/Models/Post.ts'
import Role from '#app/Models/Role.ts'

export default class User extends Model {
  declare id: number
  declare name: string

  phone() {
    return hasOne(this, Phone) // phones.user_id = users.id
  }

  posts() {
    return hasMany(this, Post) // posts.user_id = users.id
  }

  roles() {
    return belongsToMany(this, Role) // through role_user
  }
}
```

A relation is a query: `user.posts()` returns a query builder constrained to the user's posts.

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
const recent = await user.posts().where('active', true).latest().get()
const phone = await user.phone().getResults() // what the relation holds: a Phone or null
```

## Loaded relations: `getRelation()`

In Laravel, `$user->posts` (without parentheses) loads the relation, and `$user->posts()` is the query. A JavaScript object cannot have a method and a property with the same name. So in Amphion `user.posts()` is the query, and a loaded relation is read with `getRelation()`:

```ts
import User from '#app/Models/User.ts'

const users = await User.with('posts').get()
for (const user of users) {
  console.log(user.getRelation('posts').count()) // a Collection<Post>, typed
}
```

Reading a relation that was not loaded throws `LazyLoadingViolationException` (`E_LAZY_LOADING`).

Laravel loads it on access, which is how N+1 query problems sneak in. Node cannot pause a property read to run a query, so Amphion makes you load it: with `with()` (eager loading), or `load()`.

`relationLoaded('posts')`, `setRelation()` and `unsetRelation()` work as in Laravel. Loaded relations appear in the model's JSON under their snake_case name.

## One to one and one to many

```ts
// app/Models/Post.ts
import { belongsTo, hasMany, Model } from '@amphion/orm'
import Comment from '#app/Models/Comment.ts'
import User from '#app/Models/User.ts'

export default class Post extends Model {
  declare id: number
  declare user_id: number

  comments() {
    return hasMany(this, Comment) // comments.post_id = posts.id
  }

  user() {
    return belongsTo(this, User) // posts.user_id = users.id
  }

  author() {
    return belongsTo(this, User, 'user_id') // the column does not match the method's name
  }
}
```

The keys follow Laravel's conventions, and can be passed when they differ:
- `hasOne` / `hasMany(this, Related, foreignKey, localKey)`. The foreign key defaults to the parent's name plus `_id`: `user_id`.
- `belongsTo(this, Related, foreignKey, ownerKey)`. The foreign key defaults to the method's name plus `_id`: `user()` gives `user_id`, and `author()` gives `author_id`.

Calling `.latest()` (or any constraint) on a `hasOne` gives "has one of many": `latestPost() { return hasOne(this, Post).latest('id') }`.

## Many to many

`belongsToMany` uses a pivot table, named from both models in alphabetical order (`role_user`), with `role_id` and `user_id` columns:

```ts
// app/Models/User.ts
import { belongsToMany, Model } from '@amphion/orm'
import Role from '#app/Models/Role.ts'

export default class User extends Model {
  declare id: number

  roles() {
    return belongsToMany(this, Role).withPivot('expires_at').withTimestamps()
  }
}
```

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
for (const role of await user.roles().get()) {
  console.log(role.pivot?.expires_at)
}
const active = await user.roles().wherePivot('active', true).get()
```

`belongsToMany(this, Role, 'user_roles', 'user_id', 'role_id')` names the table and the keys.

## Has one through and has many through

```ts
// app/Models/Country.ts
import { hasManyThrough, Model } from '@amphion/orm'
import Post from '#app/Models/Post.ts'
import User from '#app/Models/User.ts'

export default class Country extends Model {
  declare id: number

  posts() {
    return hasManyThrough(this, Post, User) // countries → users.country_id → posts.user_id
  }
}
```

`hasOneThrough` works the same way.

## Polymorphic relations

A polymorphic relation lets a model belong to more than one other model through a `{name}_type` and a `{name}_id` column (`table.morphs('commentable')` in a migration):

```ts
// app/Models/Comment.ts
import { Model, morphTo } from '@amphion/orm'

export default class Comment extends Model {
  declare id: number
  declare commentable_type: string
  declare commentable_id: number

  commentable() {
    return morphTo(this) // reads commentable_type and commentable_id
  }
}
```

```ts
// app/Models/Video.ts
import { Model, morphMany } from '@amphion/orm'
import Comment from '#app/Models/Comment.ts'

export default class Video extends Model {
  declare id: number

  comments() {
    return morphMany(this, Comment, 'commentable')
  }
}
```

`morphOne` is the one-to-one form. The `_type` column stores the class name (`Video`). To store a short alias instead, and keep the data valid when classes are renamed, register a morph map once, in a provider:

```ts
import { morphMapping } from '@amphion/orm'
import Video from '#app/Models/Video.ts'

morphMapping({ video: Video })
```

## Querying relations

```ts
import Post from '#app/Models/Post.ts'

await Post.has('comments').get() // posts with at least one comment
await Post.has('comments', '>=', 3).get()
await Post.has('comments.votes').get() // nested
await Post.whereHas('comments', (query) => query.where('content', 'like', 'code%')).get()
await Post.query().whereRelation('comments', 'is_approved', false).get()
await Post.doesntHave('comments').get()
await Post.query().whereDoesntHave('comments', (query) => query.where('spam', true)).get()
```

`orWhereHas()` and `orWhereDoesntHave()` add `or` conditions. Soft-deleted related models do not count.

### Counting related models

```ts
import Post from '#app/Models/Post.ts'

const posts = await Post.withCount('comments').get()
posts.first()?.getAttribute('comments_count')

await Post.query().withCount({ 'comments as pending_comments_count': (q) => q.where('approved', false) }).get()

const post = await Post.findOrFail(1)
await post.loadCount('comments')
```

## Eager loading

Eager loading loads a relation for many models in one query per relation, instead of one query per model (the N+1 problem):

```ts
import Post from '#app/Models/Post.ts'

const posts = await Post.with('user').get() // 2 queries, for any number of posts
await Post.with('user', 'comments').get()
await Post.with('comments.user').get() // nested: 3 queries
await Post.with({ comments: (query) => query.where('approved', true).latest() }).get()
```

`without('comments')` drops an eager load, and `withOnly()` replaces them. On a model you already have, load relations later with `load()` and `loadMissing()`:

```ts
import Post from '#app/Models/Post.ts'

const post = await Post.findOrFail(1)
await post.load('comments', 'user')
await post.loadMissing('user') // only if not loaded yet
```

## Inserting and updating related models

```ts
import Comment from '#app/Models/Comment.ts'
import Post from '#app/Models/Post.ts'

const post = await Post.findOrFail(1)

await post.comments().create({ message: 'A new comment.' }) // sets post_id
await post.comments().createMany([{ message: 'One' }, { message: 'Two' }])
await post.comments().save(new Comment({ message: 'Saved' }))
await post.related('comments').create({ message: 'The same, by name' })
```

`belongsTo` relations set and clear the foreign key:

```ts
import Post from '#app/Models/Post.ts'
import User from '#app/Models/User.ts'

const post = await Post.findOrFail(1)
post.user().associate(await User.findOrFail(2))
await post.save()
post.user().dissociate()
```

Many-to-many relations change the pivot table:

```ts
import User from '#app/Models/User.ts'

const user = await User.findOrFail(1)
await user.roles().attach(1)
await user.roles().attach([1, 2], { expires_at: null })
await user.roles().attach({ 1: { expires_at: null }, 2: {} })
await user.roles().detach([1])
await user.roles().detach() // all

const changes = await user.roles().sync([1, 2, 3]) // { attached, detached, updated }
await user.roles().syncWithoutDetaching([4])
await user.roles().toggle([1, 2])
await user.roles().updateExistingPivot(1, { active: false })
```

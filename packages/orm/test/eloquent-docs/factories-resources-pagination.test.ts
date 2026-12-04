// laravel.com/docs/12.x/eloquent-factories, eloquent-resources and pagination.
import { RequestContext } from '@amphion/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../../database/test/dialects.ts'
import { Factory, JsonResource, type ModelInput } from '../../src/index.ts'
import { Comment, migrate, Post, Role, User } from './models.ts'

let sequence = 0

class UserFactory extends Factory<User> {
  model: typeof User = User
  definition(): ModelInput<User> {
    sequence++
    return { name: `User ${sequence}`, email: `user${sequence}@example.com`, password: 'hashed' }
  }
  /** State: User::factory()->suspended()->make() */
  admin(): this {
    return this.state({ is_admin: true })
  }
}

class PostFactory extends Factory<Post> {
  model: typeof Post = Post
  definition(): ModelInput<Post> {
    return { title: 'Title' }
  }
}

class CommentFactory extends Factory<Comment> {
  model: typeof Comment = Comment
  definition(): ModelInput<Comment> {
    return { message: 'Comment' }
  }
}

class RoleFactory extends Factory<Role> {
  model: typeof Role = Role
  definition(): ModelInput<Role> {
    return { name: 'Role' }
  }
}

class UserResource extends JsonResource<User> {
  toArray(): Record<string, unknown> {
    return {
      id: this.resource.id,
      name: this.resource.name,
      email: this.resource.email,
      secret: this.when(this.resource.is_admin, 'secret-value'),
      posts: this.whenLoaded('posts'),
    }
  }
}

describe.each(dialects())(
  'Eloquent docs: factories, resources and pagination on $name',
  (dialect) => {
    useDatabase(dialect)
    beforeEach(migrate)

    it('Factories: make, create, count, states, sequences', async () => {
      // $user = User::factory()->make();
      const made = await UserFactory.new().make()
      expect(made.exists).toBe(false)
      // $users = User::factory()->count(3)->make();
      expect((await UserFactory.new().count(3).make()).count()).toBe(3)
      // User::factory()->count(5)->suspended()->make();
      const admins = await UserFactory.new().count(2).admin().create()
      expect(admins.every((user) => user.is_admin)).toBe(true)
      // ->sequence(['admin' => 'Y'], ['admin' => 'N'])
      const users = await UserFactory.new()
        .count(4)
        .sequence({ is_admin: true }, { is_admin: false })
        .create()
      expect(users.map((user) => user.is_admin).all()).toEqual([true, false, true, false])
      // Overriding attributes: User::factory()->create(['name' => 'Abigail']);
      expect((await UserFactory.new().create({ name: 'Abigail' })).name).toBe('Abigail')
    })

    it('Factory Relationships: has, for, many to many', async () => {
      // User::factory()->has(Post::factory()->count(3))->create();
      const user = await UserFactory.new().has(PostFactory.new().count(3)).create()
      expect(await user.posts().count()).toBe(3)
      // Post::factory()->count(3)->for(User::factory()->state(['name' => 'Jessica Archer']))->create();
      const posts = await PostFactory.new()
        .count(2)
        .for(UserFactory.new().state({ name: 'Jessica Archer' }))
        .create()
      expect((await posts.first()?.user().getResults())?.name).toBe('Jessica Archer')
      // User::factory()->has(Role::factory()->count(3))->create();
      const withRoles = await UserFactory.new().has(RoleFactory.new().count(3)).create()
      expect(await withRoles.roles().count()).toBe(3)
      // Nested: has(Post::factory()->has(Comment::factory()->count(2)))
      const nested = await UserFactory.new()
        .has(PostFactory.new().has(CommentFactory.new().count(2)))
        .create()
      expect(await Comment.whereHas('post', (q) => q.where('user_id', nested.id)).count()).toBe(2)
    })

    it('API Resources: make, collection, conditional attributes', async () => {
      const user = await UserFactory.new().create()
      // return new UserResource(User::findOrFail($id));
      const single = JSON.parse(JSON.stringify(UserResource.make(user))) as {
        data: Record<string, unknown>
      }
      expect(Object.keys(single.data).sort()).toEqual(['email', 'id', 'name'])
      // Conditional attributes: $this->when(...), $this->whenLoaded('posts')
      const admin = await UserFactory.new().admin().has(PostFactory.new()).create()
      await admin.load('posts')
      const shaped = JSON.parse(JSON.stringify(UserResource.make(admin))) as {
        data: Record<string, unknown>
      }
      expect(shaped.data.secret).toBe('secret-value')
      expect(shaped.data.posts).toHaveLength(1)
    })

    it('Pagination: paginate, simplePaginate, cursorPaginate and the request page', async () => {
      await UserFactory.new().count(7).create()
      // User::paginate(15) with ?page=2 from the request
      const request = {
        query: (key?: string) =>
          key === undefined ? { page: '2', sort: 'name' } : key === 'page' ? '2' : undefined,
        url: () => 'http://localhost/users',
      }
      const page = await RequestContext.run(async () => {
        RequestContext.get()?.data.set(Symbol.for('amphion.http.request'), request)
        return (await User.query().orderBy('id').paginate(3)).withQueryString()
      })
      expect(page.currentPage).toBe(2)
      expect(page.all().map((user) => user.id)).toHaveLength(3)
      const json = page.toJSON()
      expect(json).toMatchObject({
        current_page: 2,
        last_page: 3,
        per_page: 3,
        total: 7,
        from: 4,
        to: 6,
      })
      expect(json.next_page_url).toBe('http://localhost/users?sort=name&page=3')
      expect((json.links as unknown[]).length).toBe(5)
      // simplePaginate(15) and cursorPaginate(15)
      const simple = await User.simplePaginate(5)
      expect(simple.hasMorePages()).toBe(true)
      const cursor = await User.query().orderBy('id').cursorPaginate(5)
      const next = await User.query()
        .orderBy('id')
        .cursorPaginate(5, { cursor: cursor.nextCursor()?.encode() ?? null })
      expect(next.count()).toBe(2)
      // UserResource::collection(User::paginate()): data, links, meta
      const collection = JSON.parse(JSON.stringify(UserResource.collection(page))) as Record<
        string,
        unknown
      >
      expect(Object.keys(collection)).toEqual(['data', 'links', 'meta'])
    })
  },
)

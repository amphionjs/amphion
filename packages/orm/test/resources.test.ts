import { describe, expect, it } from 'vitest'
import { useDatabase } from '../../database/test/dialects.ts'
import { JsonResource } from '../src/index.ts'
import { createSchema, type Post, User } from './fixtures/models.ts'

class PostResource extends JsonResource<Post> {
  toArray(): Record<string, unknown> {
    return { id: this.resource.id, title: this.resource.title }
  }
}

class UserResource extends JsonResource<User> {
  toArray(): Record<string, unknown> {
    return {
      id: this.resource.id,
      name: this.resource.name,
      admin: this.when(this.resource.is_admin, true),
      posts: this.whenLoaded('posts', () =>
        PostResource.collection(this.resource.getRelation('posts')),
      ),
    }
  }
  with(): Record<string, unknown> {
    return { version: 1 }
  }
}

describe('API resources', () => {
  useDatabase({ name: 'sqlite' })

  it('wraps a single resource in data, and leaves out missing values', async () => {
    await createSchema()
    const user = await User.create({ name: 'Ada', email: 'ada@example.com' })
    const json = JSON.parse(JSON.stringify(UserResource.make(user))) as Record<string, unknown>
    expect(json).toEqual({ data: { id: user.id, name: 'Ada' }, version: 1 })

    await user.posts().create({ title: 'Hello' })
    await user.load('posts')
    const withPosts = JSON.parse(
      JSON.stringify(UserResource.make(user).additional({ meta: 'x' })),
    ) as {
      data: { posts: unknown[] }
      meta: string
    }
    expect(withPosts.data.posts).toEqual([{ id: 1, title: 'Hello' }])
    expect(withPosts.meta).toBe('x')
  })

  it('adds links and meta to paginated collections', async () => {
    await createSchema()
    for (let i = 0; i < 3; i++) await User.create({ name: `U${i}`, email: `u${i}@example.com` })
    const page = await User.query().orderBy('id').paginate(2)
    const json = JSON.parse(JSON.stringify(UserResource.collection(page))) as {
      data: unknown[]
      links: Record<string, unknown>
      meta: Record<string, unknown>
    }
    expect(json.data).toHaveLength(2)
    expect(json.links.next).toContain('page=2')
    expect(json.meta).toMatchObject({ current_page: 1, last_page: 2, per_page: 2, total: 3 })
    const plain = JSON.parse(JSON.stringify(UserResource.collection((await User.all()).all()))) as {
      data: unknown[]
    }
    expect(plain.data).toHaveLength(3)
    // Without toArray(), the model's own JSON (hidden attributes left out) is used.
    const raw = JSON.parse(JSON.stringify(JsonResource.make(await User.firstOrFail()))) as {
      data: Record<string, unknown>
    }
    expect(raw.data.password).toBeUndefined()
    expect(raw.data.email).toBe('u0@example.com')
  })
})

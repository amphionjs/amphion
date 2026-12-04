import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import { Factory, type ModelInput } from '../src/index.ts'
import { createSchema, Post, Role, User } from './fixtures/models.ts'

class UserFactory extends Factory<User> {
  model: typeof User = User
  static #n = 0
  definition(): ModelInput<User> {
    UserFactory.#n++
    return { name: `User ${UserFactory.#n}`, email: `user${UserFactory.#n}@example.com` }
  }
  admin(): this {
    return this.state({ is_admin: true })
  }
}

class PostFactory extends Factory<Post> {
  model: typeof Post = Post
  definition(): ModelInput<Post> {
    return { title: 'A post', user_id: UserFactory.new() as never }
  }
}

class RoleFactory extends Factory<Role> {
  model: typeof Role = Role
  definition(): ModelInput<Role> {
    return { name: 'role' }
  }
}

describe.each(dialects())('factories on $name', (dialect) => {
  useDatabase(dialect)
  beforeEach(createSchema)

  it('makes and creates models', async () => {
    const made = await UserFactory.new().make()
    expect(made.exists).toBe(false)
    const user = await UserFactory.new().admin().create({ name: 'Given' })
    expect(user.exists).toBe(true)
    expect(user.name).toBe('Given')
    expect(user.is_admin).toBe(true)

    const many = await UserFactory.new().count(3).create()
    expect(many.count()).toBe(3)
    expect(await User.count()).toBe(4)
  })

  it('applies sequences and states', async () => {
    const users = await UserFactory.new()
      .count(4)
      .sequence({ is_admin: true }, { is_admin: false })
      .state((attributes) => ({ name: `${String(attributes.name)}!` }))
      .create()
    expect(users.map((user) => user.is_admin).all()).toEqual([true, false, true, false])
    expect(users.every((user) => user.name.endsWith('!'))).toBe(true)
    const indexed = await UserFactory.new()
      .count(2)
      .sequence(({ index }) => ({ name: `N${index}` }))
      .make()
    expect(indexed.map((user) => user.name).all()).toEqual(['N0', 'N1'])
  })

  it('creates parents from factory attributes, for() and has()', async () => {
    const post = await PostFactory.new().create()
    expect(await User.count()).toBe(1)
    expect(post.user_id).toBe((await User.firstOrFail()).id)

    const owner = await UserFactory.new().create()
    const owned = await PostFactory.new().for(owner, 'author').create()
    expect(owned.user_id).toBe(owner.id)

    const author = await UserFactory.new()
      .has(
        PostFactory.new()
          .state({ user_id: null as never })
          .count(2),
      )
      .has(RoleFactory.new().count(2))
      .create()
    expect(await author.posts().count()).toBe(2)
    expect(await author.roles().count()).toBe(2)
  })

  it('runs after hooks', async () => {
    const seen: string[] = []
    await UserFactory.new()
      .afterMaking((user) => seen.push(`made ${user.exists}`))
      .afterCreating((user) => seen.push(`created ${user.exists}`))
      .create()
    expect(seen).toEqual(['made false', 'created true'])
  })
})

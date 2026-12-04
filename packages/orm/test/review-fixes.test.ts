// Regression tests for the findings of the Phase 4 review.
import { DB, Schema } from '@amphion/database'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import {
  type BelongsToMany,
  belongsToMany,
  Factory,
  type HasMany,
  hasMany,
  Model,
  type ModelInput,
  type ModelQueryBuilder,
  morphMapping,
} from '../src/index.ts'
import { createSchema, Post, User } from './fixtures/models.ts'

class Category extends Model {
  static fillable: string[] = ['name', 'parent_id']
  static timestamps = false
  declare id: number
  declare name: string
  declare parent_id: number | null

  children(): HasMany<Category> {
    return hasMany(this, Category, 'parent_id')
  }
}

class Tag extends Model {
  static fillable: string[] = ['code']
  static primaryKey = 'code'
  static incrementing = false
  static timestamps = false
  declare code: string
}

class Article extends Model {
  static fillable: string[] = ['title']
  static timestamps = false
  declare id: number

  tags(): BelongsToMany<Tag> {
    return belongsToMany(this, Tag, 'article_tag', 'article_id', 'tag_code')
  }
}

class Mapped extends Model {
  static table = 'users'
  static booted(): void {
    this.addGlobalScope('admins', (query: ModelQueryBuilder<Mapped>) => {
      query.where('is_admin', true)
    })
  }
}

class UserFactory extends Factory<User> {
  model: typeof User = User
  definition(): ModelInput<User> {
    return { name: this.faker.person.fullName(), email: this.faker.internet.email().toLowerCase() }
  }
}

class PostFactory extends Factory<Post> {
  model: typeof Post = Post
  definition(): ModelInput<Post> {
    return { title: this.faker.lorem.sentence() }
  }
}

describe.each(dialects())('review fixes on $name', (dialect) => {
  useDatabase(dialect)

  beforeEach(async () => {
    await createSchema()
    for (const table of ['article_tag', 'articles', 'tags', 'categories'])
      await Schema.dropIfExists(table)
    await Schema.create('categories', (table) => {
      table.id()
      table.string('name')
      table.foreignId('parent_id').nullable()
    })
    await Schema.create('tags', (table) => {
      table.string('code').primary()
    })
    await Schema.create('articles', (table) => {
      table.id()
      table.string('title')
    })
    await Schema.create('article_tag', (table) => {
      table.integer('article_id')
      table.string('tag_code')
    })
  })

  it('aliases self-referencing relations in whereHas and withCount', async () => {
    const root = await Category.create({ name: 'root' })
    await Category.create({ name: 'a', parent_id: root.id })
    await Category.create({ name: 'b', parent_id: root.id })
    expect((await Category.whereHas('children').pluck('name')).all()).toEqual(['root'])
    expect((await Category.doesntHave('children').orderBy('name').pluck('name')).all()).toEqual([
      'a',
      'b',
    ])
    const counted = await Category.withCount('children').orderBy('id').get()
    expect(
      counted.map((category) => Number(category.getAttribute('children_count'))).all(),
    ).toEqual([2, 0, 0])
  })

  it('keeps string keys as given when syncing a pivot', async () => {
    await Tag.create({ code: '007' })
    await Tag.create({ code: '7' })
    const article = await Article.create({ title: 'Bond' })
    await article.tags().sync(['007'])
    expect((await DB.table('article_tag').pluck('tag_code')).all()).toEqual(['007'])
    await article.tags().toggle(['7'])
    expect((await article.tags().orderBy('code').pluck('code')).all()).toEqual(['007', '7'])
    await article.tags().attach({ '007': {} })
    expect(await DB.table('article_tag').where('tag_code', '007').count()).toBe(2)
  })

  it('keeps listeners and global scopes when a morph map is registered later', async () => {
    const seen: string[] = []
    Mapped.creating(() => {
      seen.push('creating')
    })
    await User.create({ name: 'Root', email: 'root@example.com', is_admin: true })
    await User.create({ name: 'Ann', email: 'ann@example.com' })
    expect(await Mapped.count()).toBe(1)
    morphMapping({ mapped: Mapped })
    expect(await Mapped.count()).toBe(1)
    await Mapped.forceCreate({ name: 'New', email: 'new@example.com' })
    expect(seen).toEqual(['creating'])
  })

  it('creates one parent for every model with for(factory), and lends this.faker', async () => {
    const posts = await PostFactory.new().count(3).for(UserFactory.new(), 'user').create()
    expect(await User.count()).toBe(1)
    expect(new Set(posts.map((post) => post.user_id).all()).size).toBe(1)
    expect(posts.first()?.title.length).toBeGreaterThan(0)
  })
})

describe.skipIf(!process.env.DB_PG_URL)('fresh() and refresh() on a split connection', () => {
  const url = process.env.DB_PG_URL as string
  const db = useDatabase(
    { name: 'pgsql', url },
    {
      config: {
        connections: {
          // The read side points at a port where nothing listens: any read would fail.
          split: { driver: 'pgsql', url, read: { port: 1 }, pool: { acquireTimeout: 2000 } },
        },
      },
    },
  )

  it('reloads from the write connection, as Laravel does', async () => {
    class Note extends Model {
      static connection = 'split'
      static fillable: string[] = ['body']
      static timestamps = false
      declare id: number
      declare body: string
    }
    await db.manager
      .connection('split')
      .statement('create temporary table notes (id serial primary key, body text)')
    const note = await Note.create({ body: 'saved' })
    await note.refresh()
    expect((await note.fresh())?.body).toBe('saved')
    await expect(Note.query().first()).rejects.toThrow()
  })
})

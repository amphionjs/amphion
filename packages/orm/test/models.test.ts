import { DB } from '@amphion/database'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import {
  LazyLoadingViolationException,
  MassAssignmentException,
  Model,
  ModelNotFoundException,
} from '../src/index.ts'
import { Comment, createSchema, Post, User } from './fixtures/models.ts'

describe.each(dialects())('models on $name', (dialect) => {
  useDatabase(dialect)

  beforeEach(async () => {
    await createSchema()
    for (const Class of [User, Post, Comment]) Class.flushEventListeners()
  })

  const ada = () =>
    User.create({
      name: 'Ada',
      email: 'ADA@example.com',
      password: 'secret',
      settings: { theme: 'dark' },
    })

  it('creates, finds, updates and deletes', async () => {
    const user = await ada()
    expect(user.exists).toBe(true)
    expect(user.wasRecentlyCreated).toBe(true)
    expect(typeof user.id).toBe('number')
    expect(user.email).toBe('ada@example.com') // the setter (mutator) lower-cased it
    expect(user.created_at).toBeInstanceOf(Temporal.Instant)

    const found = await User.findOrFail(user.id)
    expect(found.name).toBe('Ada')
    expect(found.is_admin).toBe(false)
    expect(found.settings).toEqual({ theme: 'dark' })
    expect(found.created_at?.epochMilliseconds).toBe(user.created_at?.epochMilliseconds)

    found.name = 'Ada Lovelace'
    expect(found.isDirty()).toBe(true)
    expect(found.isDirty('name')).toBe(true)
    expect(found.isDirty('email')).toBe(false)
    expect(found.getOriginal('name')).toBe('Ada')
    await found.save()
    expect(found.wasChanged('name')).toBe(true)
    expect(found.isClean()).toBe(true)
    expect((await User.find(user.id))?.name).toBe('Ada Lovelace')

    await found.update({ name: 'A. Lovelace' })
    expect((await found.fresh())?.name).toBe('A. Lovelace')

    expect(await found.delete()).toBe(true)
    expect(await User.find(user.id)).toBeUndefined()
    await expect(User.findOrFail(user.id)).rejects.toBeInstanceOf(ModelNotFoundException)
    const error = await User.findOrFail(999).catch((e: unknown) => e)
    expect((error as ModelNotFoundException).status).toBe(404)
  })

  it('tracks changes inside JSON attributes', async () => {
    const user = await ada()
    const settings = user.settings as Record<string, unknown>
    settings.theme = 'light'
    expect(user.isDirty('settings')).toBe(true)
    await user.save()
    expect((await User.find(user.id))?.settings).toEqual({ theme: 'light' })
  })

  it('protects against mass assignment', async () => {
    class Locked extends Model {
      static table = 'users'
    }
    expect(() => new Locked({ name: 'x' })).toThrow(MassAssignmentException)

    const user = new User({ name: 'Bob', email: 'b@example.com', id: 99, is_admin: true })
    // id is not fillable: dropped silently, as in Laravel.
    expect(user.getAttribute('id')).toBeUndefined()
    Model.preventSilentlyDiscardingAttributes()
    try {
      expect(() => new User({ id: 5 })).toThrow(MassAssignmentException)
    } finally {
      Model.preventSilentlyDiscardingAttributes(false)
    }
    const forced = new User().forceFill({ id: 7 })
    expect(forced.id).toBe(7)
  })

  it('casts attributes', async () => {
    const user = await User.create({
      name: 'C',
      email: 'c@example.com',
      balance: 12.34,
      is_admin: 1,
    })
    expect(user.balance).toBe(12.34)
    expect(user.is_admin).toBe(true)
    const raw = await DB.table('users').where('id', user.id).first()
    expect(Number(raw?.balance)).toBe(1234)
    const fresh = await User.findOrFail(user.id)
    expect(fresh.balance).toBe(12.34)
    expect(fresh.is_admin).toBe(true)

    const post = await Post.create({
      user_id: user.id,
      title: 'T',
      published_at: '2026-12-04T09:30:00Z',
    })
    expect(post.published_at).toBeInstanceOf(Temporal.Instant)
    const loaded = await Post.findOrFail(post.id)
    expect(loaded.published_at?.toString()).toBe('2026-12-04T09:30:00Z')
    expect(loaded.isDirty()).toBe(false)
    loaded.published_at = Temporal.Instant.from('2026-12-04T09:30:00Z')
    expect(loaded.isDirty('published_at')).toBe(false)
  })

  it('serializes with hidden, appends and relations', async () => {
    const user = await ada()
    const json = JSON.parse(JSON.stringify(user)) as Record<string, unknown>
    expect(json.password).toBeUndefined()
    expect(json.display_name).toBe('Ada <ada@example.com>')
    expect(typeof json.created_at).toBe('string')
    user.makeVisible('password')
    expect(user.toArray().password).toBe('secret')
    user.makeHidden('email')
    expect(user.toArray().email).toBeUndefined()
  })

  it('runs scopes', async () => {
    await ada()
    await User.create({ name: 'Root', email: 'root@example.com', is_admin: true })
    expect((await User.query().admins().get()).map((u) => u.name).all()).toEqual(['Root'])
    expect(await User.query().named('Ada').count()).toBe(1)
    expect(await User.query().admins().named('Ada').count()).toBe(0)
  })

  it('soft deletes', async () => {
    const user = await ada()
    const post = await Post.create({ user_id: user.id, title: 'Hello' })
    await post.delete()
    expect(post.trashed()).toBe(true)
    expect(await Post.find(post.id)).toBeUndefined()
    expect(await Post.withTrashed().count()).toBe(1)
    expect(await Post.onlyTrashed().count()).toBe(1)
    // an orWhere cannot escape the soft delete scope
    expect(await Post.where('id', post.id).orWhere('title', 'Hello').count()).toBe(0)
    const trashed = await Post.withTrashed().findOrFail(post.id)
    await trashed.restore()
    expect(await Post.count()).toBe(1)
    await trashed.forceDelete()
    expect(await Post.withTrashed().count()).toBe(0)
  })

  it('fires events and lets -ing listeners cancel', async () => {
    const seen: string[] = []
    User.creating((user) => {
      seen.push(`creating ${user.name}`)
    })
    User.created(() => {
      seen.push('created')
    })
    User.saving((user) => {
      seen.push('saving')
      if (user.name === 'nope') return false
    })
    const user = await ada()
    expect(seen).toEqual(['saving', 'creating Ada', 'created'])
    const blocked = new User({ name: 'nope', email: 'n@example.com' })
    expect(await blocked.save()).toBe(false)
    expect(blocked.exists).toBe(false)

    class Watcher {
      static log: string[] = []
      deleted(model: User) {
        Watcher.log.push(`deleted ${model.name}`)
      }
    }
    User.observe(Watcher)
    await user.delete()
    expect(Watcher.log).toEqual(['deleted Ada'])
  })

  it('first, firstOrCreate, updateOrCreate and destroy', async () => {
    const created = await User.firstOrCreate({ email: 'x@example.com' }, { name: 'X' })
    const again = await User.firstOrCreate({ email: 'x@example.com' }, { name: 'Y' })
    expect(again.id).toBe(created.id)
    const updated = await User.updateOrCreate({ email: 'x@example.com' }, { name: 'Z' })
    expect(updated.name).toBe('Z')
    const fresh = await User.firstOrNew({ email: 'new@example.com' })
    expect(fresh.exists).toBe(false)
    expect(await User.destroy(created.id)).toBe(1)
  })

  it('increments and touches', async () => {
    const user = await ada()
    const post = await Post.create({ user_id: user.id, title: 'P' })
    await post.increment('votes', 5)
    expect(post.votes).toBe(5)
    expect((await Post.findOrFail(post.id)).votes).toBe(5)
    await Post.where('id', post.id).increment('votes')
    expect((await Post.findOrFail(post.id)).votes).toBe(6)
  })

  it('paginates models', async () => {
    for (let i = 0; i < 5; i++) await User.create({ name: `U${i}`, email: `u${i}@example.com` })
    const page = await User.query().orderBy('id').paginate(2, { page: 2 })
    expect(page.total).toBe(5)
    expect(page.all().map((user) => user.name)).toEqual(['U2', 'U3'])
    expect(page.all()[0]).toBeInstanceOf(User)
    const json = JSON.parse(JSON.stringify(page)) as { data: Record<string, unknown>[] }
    expect(json.data[0]?.password).toBeUndefined()
  })

  it('refuses to read relations that were not loaded', async () => {
    const user = await ada()
    expect(() => user.getRelation('posts')).toThrow(LazyLoadingViolationException)
  })
})

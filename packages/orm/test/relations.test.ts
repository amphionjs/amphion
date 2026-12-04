import { type Collection, collect } from '@amphion/core'
import { DB } from '@amphion/database'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import { Comment, Country, createSchema, Post, Role, User, Video } from './fixtures/models.ts'

describe.each(dialects())('relations on $name', (dialect) => {
  useDatabase(dialect)

  let ada: User
  let bob: User

  beforeEach(async () => {
    await createSchema()
    const uk = await Country.create({ name: 'UK' })
    ada = await User.create({ name: 'Ada', email: 'ada@example.com', country_id: uk.id })
    bob = await User.create({ name: 'Bob', email: 'bob@example.com', country_id: uk.id })
    await ada.posts().create({ title: 'First', votes: 3 })
    await ada.posts().create({ title: 'Second', votes: 10, published_at: '2026-01-01T00:00:00Z' })
    await bob.posts().create({ title: 'Bob post' })
  })

  it('queries hasMany and belongsTo', async () => {
    expect(await ada.posts().count()).toBe(2)
    const titles = (await ada.posts().where('votes', '>', 5).get()).map((post) => post.title)
    expect(titles.all()).toEqual(['Second'])
    expect(await ada.posts().published().count()).toBe(1)

    const post = await Post.where('title', 'Bob post').firstOrFail()
    const author = await post.author().getResults()
    expect(author?.name).toBe('Bob')
    expect((await post.user().first())?.name).toBe('Bob')
    expect((await ada.latestPost().getResults())?.title).toBe('Second')
  })

  it('eager loads with one query per relation', async () => {
    DB.enableQueryLog()
    DB.flushQueryLog()
    const users = await User.with('posts', 'country').orderBy('id').get()
    expect(DB.getQueryLog()).toHaveLength(3)
    DB.disableQueryLog()
    const [first, second] = users.all() as [User, User]
    expect(first.getRelation('posts').count()).toBe(2)
    expect(
      second
        .getRelation('posts')
        .map((post) => post.title)
        .all(),
    ).toEqual(['Bob post'])
    expect(first.getRelation('country')?.name).toBe('UK')

    const json = JSON.parse(JSON.stringify(first)) as {
      posts: unknown[]
      country: { name: string }
    }
    expect(json.posts).toHaveLength(2)
    expect(json.country.name).toBe('UK')

    const constrained = await User.with({ posts: (query) => query.where('votes', '>', 5) })
      .where('name', 'Ada')
      .firstOrFail()
    expect(constrained.getRelation('posts').count()).toBe(1)

    const nested = await Post.with('author.country').orderBy('id').get()
    expect(nested.first()?.getRelation('author')?.getRelation('country')?.name).toBe('UK')

    await bob.load('posts')
    expect(bob.relationLoaded('posts')).toBe(true)
  })

  it('filters by relations and counts them', async () => {
    const withPopular = await User.whereHas('posts', (query) =>
      query.where('votes', '>=', 10),
    ).pluck('name')
    expect(withPopular.all()).toEqual(['Ada'])
    expect((await User.has('posts', '>=', 2).pluck('name')).all()).toEqual(['Ada'])
    const carol = await User.create({ name: 'Carol', email: 'carol@example.com' })
    expect((await User.doesntHave('posts').pluck('name')).all()).toEqual(['Carol'])
    expect(await User.has('posts.comments').count()).toBe(0)

    const counted = await User.withCount('posts').orderBy('id').get()
    expect(counted.map((user) => Number(user.getAttribute('posts_count'))).all()).toEqual([2, 1, 0])
    await carol.loadCount('posts')
    expect(carol.getAttribute('posts_count')).toBe(0)

    // Soft-deleted posts are not counted.
    await (await Post.where('title', 'Bob post').firstOrFail()).delete()
    expect((await User.has('posts').pluck('name')).all()).toEqual(['Ada'])
  })

  it('associates and dissociates belongsTo', async () => {
    const post = new Post({ title: 'Draft' })
    post.author().associate(bob)
    expect(post.user_id).toBe(bob.id)
    expect(post.getRelation('author')?.name).toBe('Bob')
    await post.save()
    expect((await Post.where('title', 'Draft').firstOrFail()).user_id).toBe(bob.id)
  })

  it('handles many-to-many with pivot data', async () => {
    const admin = await Role.create({ name: 'admin' })
    const editor = await Role.create({ name: 'editor' })
    await ada.roles().attach(admin.id, { level: 5 })
    await ada.roles().attach([editor])
    const roles = await ada.roles().orderBy('name').get()
    expect(roles.map((role) => role.name).all()).toEqual(['admin', 'editor'])
    expect(roles.first()?.pivot?.level).toBe(5)
    expect(roles.first()?.pivot?.created_at).toBeTruthy()

    const result = await ada.roles().sync({ [editor.id]: { level: 2 } })
    expect(result.detached).toEqual([admin.id])
    expect(result.updated).toEqual([editor.id])
    expect((await ada.roles().get()).map((role) => role.name).all()).toEqual(['editor'])

    await ada.roles().toggle([admin.id, editor.id])
    expect((await ada.roles().pluck('name')).all()).toEqual(['admin'])

    const users = await User.with('roles').orderBy('id').get()
    expect(
      users
        .first()
        ?.getRelation('roles')
        .map((role) => role.name)
        .all(),
    ).toEqual(['admin'])
    expect(users.last()?.getRelation('roles').count()).toBe(0)
    expect((await Role.whereHas('users').pluck('name')).all()).toEqual(['admin'])
    expect(await ada.roles().detach()).toBe(1)
  })

  it('reaches through an intermediate model', async () => {
    const uk = await Country.firstOrFail()
    expect((await uk.posts().orderBy('posts.id').pluck('title')).all()).toEqual([
      'First',
      'Second',
      'Bob post',
    ])
    const countries = await Country.with('posts').get()
    expect(countries.first()?.getRelation('posts').count()).toBe(3)
    expect(await Country.has('posts').count()).toBe(1)
  })

  it('handles polymorphic relations', async () => {
    const post = await Post.firstOrFail()
    const video = await Video.create({ title: 'Clip' })
    await post.comments().create({ body: 'Nice post', approved: true })
    await video.comments().create({ body: 'Nice video' })
    expect(await post.comments().count()).toBe(1)

    const comments = await Comment.with('commentable').orderBy('id').get()
    const targets = comments.map((comment) => comment.getRelation('commentable'))
    expect(targets.first()).toBeInstanceOf(Post)
    expect(targets.last()).toBeInstanceOf(Video)
    expect((await comments.first()?.commentable().getResults())?.getKey()).toBe(post.id)

    const posts = await Post.with('comments')
      .whereHas('comments', (q) => q.where('approved', true))
      .get()
    expect(posts.count()).toBe(1)
    expect(
      (posts.first()?.getRelation('comments') as Collection<Comment> | undefined)?.first()?.body,
    ).toBe('Nice post')
  })

  it('creates many and saves through relations', async () => {
    await bob.posts().createMany([{ title: 'A' }, { title: 'B' }])
    expect(await bob.posts().count()).toBe(3)
    const post = new Post({ title: 'Saved' })
    await bob.posts().save(post)
    expect(post.user_id).toBe(bob.id)
    expect(await bob.related('posts').count()).toBe(4)
    expect(collect([1]).count()).toBe(1)
  })
})

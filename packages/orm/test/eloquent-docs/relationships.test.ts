// laravel.com/docs/12.x/eloquent-relationships, example by example.
import { DB } from '@amphion/database'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../../database/test/dialects.ts'
import { LazyLoadingViolationException } from '../../src/index.ts'
import {
  Car,
  Comment,
  Deployment,
  Environment,
  Image,
  Mechanic,
  migrate,
  Owner,
  Phone,
  Post,
  Project,
  Role,
  User,
} from './models.ts'

describe.each(dialects())('Eloquent docs: eloquent-relationships.md on $name', (dialect) => {
  useDatabase(dialect)
  let user: User

  beforeEach(async () => {
    await migrate()
    user = await User.create({ name: 'Taylor', email: 'taylor@example.com' })
  })

  it('One to One: hasOne and belongsTo', async () => {
    await Phone.create({ number: '555-1234', user_id: user.id })
    // $phone = User::find(1)->phone;
    const phone = await (await User.findOrFail(user.id)).phone().getResults()
    expect(phone?.number).toBe('555-1234')
    // $user = Phone::find(1)->user;
    expect((await phone?.user().getResults())?.name).toBe('Taylor')
  })

  it('One to Many: hasMany, belongsTo, chaining constraints', async () => {
    const post = await user.posts().create({ title: 'Hello' })
    await post
      .comments()
      .createMany([{ message: 'A new comment.' }, { message: 'Another new comment.' }])
    // $comments = Post::find(1)->comments;
    expect((await post.comments().getResults()).count()).toBe(2)
    // $comment = Post::find(1)->comments()->where('title', 'foo')->first();
    expect((await post.comments().where('message', 'Another new comment.').first())?.message).toBe(
      'Another new comment.',
    )
    // $comment = Comment::find(1); return $comment->post->title;
    const comment = await Comment.firstOrFail()
    expect((await comment.post().getResults())?.title).toBe('Hello')
    // Automatic hydration of parent models: $post->comments->each(...)
    await post.load('comments')
    expect(post.getRelation('comments').count()).toBe(2)
  })

  it('Has One Through and Has Many Through', async () => {
    const mechanic = await Mechanic.create({ name: 'Bob' })
    const car = await Car.create({ model: 'Model T', mechanic_id: mechanic.id })
    await Owner.create({ name: 'Ann', car_id: car.id })
    expect((await mechanic.carOwner().getResults())?.name).toBe('Ann')

    const project = await Project.create({ name: 'Amphion' })
    const env = await Environment.create({ name: 'production', project_id: project.id })
    await Deployment.create({ commit_hash: 'abc', environment_id: env.getKey() })
    await Deployment.create({ commit_hash: 'def', environment_id: env.getKey() })
    expect((await project.deployments().pluck('commit_hash')).all().sort()).toEqual(['abc', 'def'])
  })

  it('Many to Many: pivot, withPivot, withTimestamps, wherePivot', async () => {
    const admin = await Role.create({ name: 'admin' })
    const editor = await Role.create({ name: 'editor' })
    // $user->roles()->attach($roleId, ['expires' => $expires]);
    await user.roles().attach(admin.id)
    await admin.users().attach(user, { active: false })
    await user.roles().attach(editor)
    // foreach ($user->roles as $role) { echo $role->pivot->created_at; }
    const roles = await admin.users().get()
    expect(roles.count()).toBe(2)
    // Only the row attached through admin.users() (withTimestamps) has its timestamps.
    expect(roles.all().filter((role) => role.pivot?.created_at).length).toBe(1)
    // ->wherePivot('active', 1)
    expect(await admin.users().wherePivot('active', true).count()).toBe(1)
    // Retrieving intermediate columns: $user->roles()->orderBy('name')->get()
    expect((await user.roles().orderBy('name').pluck('name')).all()).toEqual([
      'admin',
      'admin',
      'editor',
    ])
  })

  it('Polymorphic: One to One and One to Many', async () => {
    const post = await user.posts().create({ title: 'Hello' })
    await post.image().create({ url: 'post.jpg' })
    await user.image().create({ url: 'user.jpg' })
    // $image = Post::find(1)->image;
    expect((await post.image().getResults())?.url).toBe('post.jpg')
    // $imageable = Image::find(1)->imageable;
    const image = await Image.where('url', 'user.jpg').firstOrFail()
    const owner = await image.imageable().getResults()
    expect(owner).toBeInstanceOf(User)
    // Eager loading a morphTo with mixed types: Image::with('imageable')->get()
    const images = await Image.with('imageable').orderBy('id').get()
    expect(images.map((item) => item.getRelation('imageable')?.constructor.name).all()).toEqual([
      'Post',
      'User',
    ])
  })

  it('Querying Relationship Existence and Absence', async () => {
    const post = await user.posts().create({ title: 'Popular' })
    await user.posts().create({ title: 'Quiet' })
    for (let i = 0; i < 3; i++) await post.comments().create({ message: `code ${i}`, votes: i })
    // Post::has('comments')->get(); Post::has('comments', '>=', 3)->get();
    expect((await Post.has('comments').pluck('title')).all()).toEqual(['Popular'])
    expect(await Post.has('comments', '>=', 3).count()).toBe(1)
    expect(await Post.has('comments', '>=', 4).count()).toBe(0)
    // Nested: Post::has('comments.images')
    expect(await User.has('posts.comments').count()).toBe(1)
    // Post::whereHas('comments', fn ($q) => $q->where('content', 'like', 'code%'))
    expect(
      await Post.whereHas('comments', (q) => q.where('message', 'like', 'code%')).count(),
    ).toBe(1)
    // Post::whereRelation('comments', 'is_approved', false)
    expect(await Post.query().whereRelation('comments', 'votes', '>=', 2).count()).toBe(1)
    // Post::doesntHave('comments')->get(); whereDoesntHave
    expect((await Post.doesntHave('comments').pluck('title')).all()).toEqual(['Quiet'])
    expect(
      await Post.query()
        .whereDoesntHave('comments', (q) => q.where('votes', '>', 5))
        .count(),
    ).toBe(2)
  })

  it('Aggregating Related Models: withCount', async () => {
    const post = await user.posts().create({ title: 'One' })
    await post.comments().create({ message: 'x', votes: 10 })
    await post.comments().create({ message: 'y', votes: 0 })
    // Post::withCount('comments')->get(); echo $post->comments_count;
    const posts = await Post.withCount('comments').get()
    expect(Number(posts.first()?.getAttribute('comments_count'))).toBe(2)
    // withCount(['votes', 'comments as pending_comments_count' => fn ($q) => ...])
    const counted = await Post.query()
      .withCount({ 'comments as popular_comments_count': (q) => q.where('votes', '>', 5) })
      .firstOrFail()
    expect(Number(counted.getAttribute('popular_comments_count'))).toBe(1)
    // $book->loadCount('genres');
    await post.loadCount('comments')
    expect(post.getAttribute('comments_count')).toBe(2)
  })

  it('Eager Loading: with, nested, constrained, lazy (load/loadMissing), and N+1 protection', async () => {
    for (let i = 0; i < 3; i++) {
      const author = await User.create({ name: `Author ${i}`, email: `a${i}@example.com` })
      const post = await author.posts().create({ title: `Post ${i}` })
      await post.comments().create({ message: `Comment ${i}` })
    }
    DB.enableQueryLog()
    DB.flushQueryLog()
    // $books = Book::with('author')->get(); — 2 queries instead of N + 1
    const posts = await Post.with('user').get()
    expect(DB.getQueryLog()).toHaveLength(2)
    expect(posts.map((post) => post.getRelation('user')?.name).all()).toEqual([
      'Author 0',
      'Author 1',
      'Author 2',
    ])
    DB.flushQueryLog()
    // Nested: Book::with('author.contacts')->get();
    const users = await User.with('posts.comments').whereHas('posts').get()
    expect(DB.getQueryLog()).toHaveLength(3)
    expect(users.first()?.getRelation('posts').first()?.getRelation('comments').count()).toBe(1)
    DB.disableQueryLog()
    // Constraining: User::with(['posts' => fn ($q) => $q->where('title', 'like', '%code%')])
    const constrained = await User.with({ posts: (q) => q.where('title', 'Post 1') })
      .whereHas('posts')
      .get()
    expect(constrained.map((u) => u.getRelation('posts').count()).all()).toEqual([0, 1, 0])
    // Lazy eager loading: $books->load('author'); $book->loadMissing('author');
    const post = await Post.firstOrFail()
    expect(() => post.getRelation('user')).toThrow(LazyLoadingViolationException)
    await post.loadMissing('user')
    expect(post.getRelation('user')?.name).toBe('Author 0')
  })

  it('Inserting and Updating Related Models', async () => {
    const post = await user.posts().create({ title: 'Saved' })
    // $post->comments()->save($comment); saveMany; create; createMany
    const comment = new Comment({ message: 'A new comment.' })
    await post.comments().save(comment)
    expect(comment.post_id).toBe(post.id)
    await post.comments().saveMany([new Comment({ message: 'A' }), new Comment({ message: 'B' })])
    expect(await post.comments().count()).toBe(3)
    // Belongs To: $user->account()->associate($account); dissociate();
    const other = await User.create({ name: 'Other', email: 'o@example.com' })
    post.user().associate(other)
    await post.save()
    expect((await Post.findOrFail(post.id)).user_id).toBe(other.id)
    // Many to Many: attach / detach / sync / syncWithoutDetaching / toggle / updateExistingPivot
    const roles = await Promise.all(['a', 'b', 'c'].map((name) => Role.create({ name })))
    const [a, b, c] = roles as [Role, Role, Role]
    await user.roles().attach([a.id, b.id])
    await user.roles().detach(a.id)
    await user.roles().sync([b.id, c.id])
    expect((await user.roles().orderBy('name').pluck('name')).all()).toEqual(['b', 'c'])
    await user.roles().syncWithoutDetaching([a.id])
    expect(await user.roles().count()).toBe(3)
    await user.roles().toggle([a.id, b.id])
    expect((await user.roles().pluck('name')).all()).toEqual(['c'])
    await user.roles().updateExistingPivot(c.id, { active: false })
    expect(await user.roles().wherePivot('active', false).count()).toBe(1)
    await user.roles().detach()
    expect(await user.roles().count()).toBe(0)
  })
})

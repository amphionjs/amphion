import { beforeEach, describe, expect, it } from 'vitest'
import {
  DB,
  InvalidQueryException,
  QueryException,
  RecordNotFoundException,
  Schema,
  UniqueConstraintViolationException,
} from '../src/index.ts'
import { dialects, useDatabase } from './dialects.ts'

describe.each(dialects())('query builder on $name', (dialect) => {
  const db = useDatabase(dialect)

  beforeEach(async () => {
    await Schema.dropIfExists('posts')
    await Schema.dropIfExists('users')
    await Schema.create('users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.integer('votes').default(0)
      table.boolean('active').default(true)
      table.json('settings').nullable()
      table.timestamps()
    })
    await Schema.create('posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained().cascadeOnDelete()
      table.string('title')
      table.decimal('price', 8, 2).default(0)
      table.timestamp('published_at').nullable()
    })
    await DB.table('users').insert([
      { name: 'Ada', email: 'ada@example.com', votes: 120, active: true },
      { name: 'Bob', email: 'bob@example.com', votes: 40, active: false },
      { name: 'Cleo', email: 'cleo@example.com', votes: 300, active: true },
    ])
  })

  it('selects rows with where clauses', async () => {
    const names = await DB.table('users').where('votes', '>', 100).orderBy('name').pluck('name')
    expect(names.all()).toEqual(['Ada', 'Cleo'])

    const one = await DB.table('users').where('name', 'Bob').first()
    expect(one?.email).toBe('bob@example.com')

    const grouped = await DB.table('users')
      .where('active', true)
      .where((q) => q.where('votes', '<', 50).orWhere('name', 'Cleo'))
      .pluck('name')
    expect(grouped.all()).toEqual(['Cleo'])

    expect(await DB.table('users').where({ name: 'Ada', active: true }).count()).toBe(1)
    expect(await DB.table('users').whereIn('name', ['Ada', 'Bob']).count()).toBe(2)
    expect(await DB.table('users').whereIn('name', []).count()).toBe(0)
    expect(await DB.table('users').whereNotIn('name', ['Ada']).count()).toBe(2)
    expect(await DB.table('users').whereNull('settings').count()).toBe(3)
    expect(await DB.table('users').where('settings', null).count()).toBe(3)
    expect(await DB.table('users').whereNot('settings', null).count()).toBe(0)
    expect(await DB.table('users').whereBetween('votes', [50, 200]).pluck('name')).toEqual(
      expect.objectContaining({ items: ['Ada'] }),
    )
    expect(await DB.table('users').whereColumn('votes', '>', 'id').count()).toBe(3)
    expect(await DB.table('users').whereLike('name', 'ad%').count()).toBe(1)
    expect(await DB.table('users').whereLike('name', 'ad%', true).count()).toBe(0)
  })

  it('rejects unknown operators and directions', () => {
    expect(() => DB.table('users').where('votes', 'drop table', 1)).toThrow(InvalidQueryException)
    expect(() => DB.table('users').orderBy('name', 'desc; drop table users')).toThrow(
      InvalidQueryException,
    )
  })

  it('quotes identifiers and binds values', async () => {
    const evil = "x' or '1'='1"
    expect(await DB.table('users').where('name', evil).count()).toBe(0)
    const query = DB.table('users').where('name', evil)
    expect(query.toSql()).not.toContain(evil)
    expect(query.getBindings()).toEqual([evil])
    await expect(DB.table('users').where('name; drop', 1).get()).rejects.toThrow(QueryException)
    expect(await DB.table('users').count()).toBe(3)
  })

  it('runs aggregates', async () => {
    expect(await DB.table('users').count()).toBe(3)
    expect(await DB.table('users').sum('votes')).toBe(460)
    expect(await DB.table('users').max('votes')).toBe(300)
    expect(await DB.table('users').min('votes')).toBe(40)
    expect(Math.round((await DB.table('users').avg('votes')) ?? 0)).toBe(153)
    expect(await DB.table('users').where('votes', '>', 1000).avg('votes')).toBeNull()
    expect(await DB.table('users').exists()).toBe(true)
    expect(await DB.table('users').where('votes', 0).doesntExist()).toBe(true)
    const grouped = await DB.table('users').select('active').groupBy('active').count()
    expect(grouped).toBe(2)
  })

  it('inserts, updates, increments and deletes', async () => {
    const id = await DB.table('users').insertGetId({ name: 'Dan', email: 'dan@example.com' })
    expect(typeof id).toBe('number')
    expect((await DB.table('users').find(id))?.name).toBe('Dan')

    expect(await DB.table('users').where('id', id).update({ votes: 5 })).toBe(1)
    await DB.table('users').where('id', id).increment('votes', 2, { name: 'Daniel' })
    const row = await DB.table('users').where('id', id).first()
    expect(row).toMatchObject({ name: 'Daniel', votes: 7 })
    await DB.table('users').where('id', id).decrement('votes')
    expect(await DB.table('users').where('id', id).value('votes')).toBe(6)

    expect(await DB.table('users').delete(id)).toBe(1)
    expect(await DB.table('users').count()).toBe(3)
  })

  it('stores objects as JSON and dates in UTC', async () => {
    await DB.table('users')
      .where('name', 'Ada')
      .update({ settings: { theme: 'dark' } })
    const settings = await DB.table('users').where('name', 'Ada').value<unknown>('settings')
    const parsed = typeof settings === 'string' ? JSON.parse(settings) : settings
    expect(parsed).toEqual({ theme: 'dark' })

    const ada = await DB.table('users').where('name', 'Ada').value<number>('id')
    await DB.table('posts').insert({
      user_id: ada,
      title: 'Hello',
      published_at: new Date('2026-12-04T09:30:00Z'),
    })
    const published = await DB.table('posts').value<string>('published_at')
    expect(String(published)).toMatch(/^2026-12-04[ T]09:30:00/)
    expect(await DB.table('posts').whereDate('published_at', '2026-12-04').count()).toBe(1)
    expect(await DB.table('posts').whereYear('published_at', 2026).count()).toBe(1)
    expect(await DB.table('posts').whereMonth('published_at', '>', 11).count()).toBe(1)
  })

  it('wraps unique violations', async () => {
    const error = await DB.table('users')
      .insert({ name: 'Ada2', email: 'ada@example.com' })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(UniqueConstraintViolationException)
    expect((error as QueryException).code).toBe('E_UNIQUE_VIOLATION')
    // The binding value never appears in the SQL part of the message.
    expect((error as QueryException).sql).not.toContain('ada@example.com')
  })

  it('never puts binding values into query error messages', async () => {
    const secret = `s3cret-${Date.now()}`
    const error = await DB.table('users')
      .insert({ name: secret, email: null })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(QueryException)
    expect((error as Error).message).not.toContain(secret)
  })

  it('upserts and inserts or ignores', async () => {
    await DB.table('users').upsert(
      [
        { name: 'Ada Lovelace', email: 'ada@example.com', votes: 1 },
        { name: 'Eve', email: 'eve@example.com', votes: 2 },
      ],
      ['email'],
      ['name', 'votes'],
    )
    expect(await DB.table('users').where('email', 'ada@example.com').value('name')).toBe(
      'Ada Lovelace',
    )
    expect(await DB.table('users').count()).toBe(4)
    await DB.table('users').insertOrIgnore({ name: 'X', email: 'eve@example.com' })
    expect(await DB.table('users').count()).toBe(4)
    await DB.table('users').updateOrInsert({ email: 'zed@example.com' }, { name: 'Zed' })
    await DB.table('users').updateOrInsert({ email: 'zed@example.com' }, { name: 'Zed 2' })
    expect(await DB.table('users').where('email', 'zed@example.com').value('name')).toBe('Zed 2')
  })

  it('joins tables', async () => {
    const ada = await DB.table('users').where('name', 'Ada').value<number>('id')
    await DB.table('posts').insert([
      { user_id: ada, title: 'One' },
      { user_id: ada, title: 'Two' },
    ])
    const rows = await DB.table('users')
      .join('posts', 'users.id', '=', 'posts.user_id')
      .select('users.name', 'posts.title')
      .orderBy('posts.title')
      .get()
    expect(rows.all()).toEqual([
      { name: 'Ada', title: 'One' },
      { name: 'Ada', title: 'Two' },
    ])
    const left = await DB.table('users')
      .leftJoin('posts', (join) =>
        join.on('users.id', '=', 'posts.user_id').where('posts.title', 'One'),
      )
      .whereNull('posts.id')
      .count()
    expect(left).toBe(2)
    const withCounts = await DB.table('users')
      .select('name')
      .selectSub(
        DB.table('posts').selectRaw('count(*)').whereColumn('posts.user_id', 'users.id'),
        'posts_count',
      )
      .orderBy('name')
      .get()
    expect(withCounts.map((row) => Number(row.posts_count)).all()).toEqual([2, 0, 0])
    expect(
      await DB.table('users')
        .whereExists((q) => q.from('posts').whereColumn('posts.user_id', 'users.id'))
        .pluck('name'),
    ).toEqual(expect.objectContaining({ items: ['Ada'] }))
  })

  it('chunks, iterates and paginates', async () => {
    const seen: string[] = []
    await DB.table('users')
      .orderBy('id')
      .chunk(2, (rows) => {
        seen.push(...rows.map((row) => String(row.name)).all())
      })
    expect(seen).toEqual(['Ada', 'Bob', 'Cleo'])
    await expect(DB.table('users').chunk(2, () => {})).rejects.toThrow(InvalidQueryException)

    const byId: string[] = []
    await DB.table('users').chunkById(1, (rows) => {
      byId.push(String(rows.first()?.name))
      return byId.length < 2
    })
    expect(byId).toEqual(['Ada', 'Bob'])

    const streamed: string[] = []
    for await (const row of DB.table('users').cursor()) streamed.push(String(row.name))
    expect(streamed).toEqual(['Ada', 'Bob', 'Cleo'])

    const page = await DB.table('users').orderBy('id').paginate(2, { page: 2 })
    expect(page.total).toBe(3)
    expect(page.lastPage()).toBe(2)
    expect(page.all().map((row) => row.name)).toEqual(['Cleo'])
    const json = page.toJSON()
    expect(json).toMatchObject({ current_page: 2, per_page: 2, total: 3, from: 3, to: 3 })
    expect(json.next_page_url).toBeNull()

    const simple = await DB.table('users').orderBy('id').simplePaginate(2)
    expect(simple.hasMorePages()).toBe(true)
    expect(simple.count()).toBe(2)

    const first = await DB.table('users').orderBy('votes', 'desc').cursorPaginate(2)
    expect(first.all().map((row) => row.name)).toEqual(['Cleo', 'Ada'])
    const next = first.nextCursor()?.encode() ?? null
    const second = await DB.table('users')
      .orderBy('votes', 'desc')
      .cursorPaginate(2, { cursor: next })
    expect(second.all().map((row) => row.name)).toEqual(['Bob'])
    expect(second.hasMorePages()).toBe(false)
    const back = await DB.table('users')
      .orderBy('votes', 'desc')
      .cursorPaginate(2, { cursor: second.previousCursor()?.encode() ?? null })
    expect(back.all().map((row) => row.name)).toEqual(['Cleo', 'Ada'])
  })

  it('fails firstOrFail with a 404 error', async () => {
    const error = await DB.table('users')
      .where('id', -1)
      .firstOrFail()
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RecordNotFoundException)
    expect((error as RecordNotFoundException).status).toBe(404)
  })

  it('runs raw queries', async () => {
    const rows = await DB.select('select name from users where votes > ? order by name', [100])
    expect(rows.map((row) => row.name)).toEqual(['Ada', 'Cleo'])
    expect(await DB.update('update users set votes = ? where name = ?', [1, 'Bob'])).toBe(1)
    expect(await DB.scalar('select count(*) from users')).toBe(3)
    const raw = await DB.table('users').select(DB.raw('count(*) as total')).first()
    expect(Number(raw?.total)).toBe(3)
  })

  it('logs and reports queries', async () => {
    const seen: string[] = []
    db.manager.listen((query) => seen.push(query.sql))
    DB.enableQueryLog()
    await DB.table('users').where('id', 1).first()
    expect(DB.getQueryLog().at(-1)?.sql).toMatch(/select \* from .users. where .id. = \? limit \?/)
    expect(seen.length).toBeGreaterThan(0)
    DB.disableQueryLog()
  })
})

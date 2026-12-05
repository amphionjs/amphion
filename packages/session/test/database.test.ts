import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { DB, Migrator, Schema } from '@amphion/database'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import {
  DatabaseSessionHandler,
  Session,
  SessionServiceProvider,
  SessionTableMissingException,
} from '../src/index.ts'

// A scratch app inside the package, so the generated migration can import @amphion/database.
const scratchRoot = join(import.meta.dirname, '.tmp')
let scratch: string

beforeAll(async () => {
  mkdirSync(scratchRoot, { recursive: true })
  scratch = mkdtempSync(join(scratchRoot, 'app-'))
  const app = Application.configure({ basePath: scratch })
    .withProviders([SessionServiceProvider])
    .withConfig({ session: { table: 'sessions' } })
    .create()
  const first = await Lyre.call(app, 'make:session-table')
  expect(first.exitCode).toBe(0)
  const again = await Lyre.call(app, 'make:session-table')
  expect(again.exitCode).toBe(1)
  Container.setInstance(undefined)
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe('make:session-table', () => {
  it("writes Laravel's sessions migration once", () => {
    const files = readdirSync(join(scratch, 'database/migrations'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^\d{4}_\d{2}_\d{2}_\d{6}_create_sessions_table\.ts$/)
    const source = readFileSync(join(scratch, 'database/migrations', files[0] as string), 'utf8')
    expect(source).toContain("Schema.create('sessions'")
    expect(source).toContain("table.integer('last_activity').index()")
  })
})

describe.each(dialects())('the database session driver on $name', (dialect) => {
  const db = useDatabase(dialect)
  const hour = 60 * 60 * 1000

  beforeEach(async () => {
    await Schema.dropIfExists('sessions')
    await Schema.dropIfExists('migrations')
    await new Migrator(db.manager, {
      paths: [join(scratch, 'database/migrations')],
      table: 'migrations',
    }).run()
  })

  const handler = (lifetime = hour, userId: unknown = null) =>
    new DatabaseSessionHandler({
      connection: db.manager.connection(),
      table: 'sessions',
      lifetime,
      userId: () => userId,
    })

  it('writes, reads, updates and destroys a session', async () => {
    const session = await new Session('s', handler(hour, 7)).start()
    session.put('cart', [1, 2])
    await session.save()

    const row = await DB.table('sessions').where('id', session.getId()).first()
    expect(Number(row?.user_id)).toBe(7)
    expect(JSON.parse(String(row?.payload)).cart).toEqual([1, 2])

    const again = await new Session('s', handler(), session.getId()).start()
    expect(again.get('cart')).toEqual([1, 2])
    again.push('cart', 3)
    await again.save()
    expect(await DB.table('sessions').count()).toBe(1)

    await handler().destroy(session.getId())
    expect(await DB.table('sessions').count()).toBe(0)
  })

  it('ignores expired sessions and collects them', async () => {
    const session = await new Session('s', handler()).start()
    await session.save()
    await DB.table('sessions')
      .where('id', session.getId())
      .update({ last_activity: Math.floor(Date.now() / 1000) - 7200 })
    expect(await handler().read(session.getId())).toBeUndefined()
    await handler().gc(hour)
    expect(await DB.table('sessions').count()).toBe(0)
  })

  it('says to migrate when the sessions table does not exist', async () => {
    await Schema.dropIfExists('sessions')
    await expect(handler().read('x'.repeat(40))).rejects.toBeInstanceOf(
      SessionTableMissingException,
    )
  })

  it('passes other read errors on as they are', async () => {
    await Schema.dropIfExists('broken_sessions')
    await Schema.create('broken_sessions', (t) => {
      t.string('id').primary()
    })
    const broken = new DatabaseSessionHandler({
      connection: db.manager.connection(),
      table: 'broken_sessions',
      lifetime: hour,
    })
    const error = await broken.read('x'.repeat(40)).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(SessionTableMissingException)
    await Schema.dropIfExists('broken_sessions')
  })

  it('treats a damaged payload as no session', async () => {
    await DB.table('sessions').insert({
      id: 'x'.repeat(40),
      payload: '{not json',
      last_activity: Math.floor(Date.now() / 1000),
    })
    expect(await handler().read('x'.repeat(40))).toBeUndefined()
  })
})

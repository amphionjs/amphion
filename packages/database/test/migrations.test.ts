import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import { guessTable } from '../src/commands/make-migration.ts'
import { DatabaseServiceProvider, DB, Migrator, Schema } from '../src/index.ts'
import { dialects, useDatabase } from './dialects.ts'

const fixtureApp = join(import.meta.dirname, 'fixtures', 'app')

// The migration lock is per server, not per test schema, so these tests wait while other files
// migrate (PostgreSQL retries every 250 ms). A slow CI runner took longer than the default 5 s.
const locked = { timeout: 30_000 }

describe.each(dialects())('migrations on $name', (dialect) => {
  const db = useDatabase(dialect, { basePath: fixtureApp })

  const lyre = async (command: string) => {
    const result = await Lyre.call(db.app, command)
    return { ...result, json: () => JSON.parse(result.output) as Record<string, unknown> }
  }

  it('runs, reports, rolls back and refreshes migrations', locked, async () => {
    await lyre('db:wipe')
    const status = await lyre('migrate:status --json')
    expect(status.json()).toEqual({
      migrations: [
        { name: '2026_01_01_000000_create_users_table', ran: false, batch: null },
        { name: '2026_01_02_000000_create_posts_table', ran: false, batch: null },
        { name: '2026_01_03_000000_add_votes_to_users_table', ran: false, batch: null },
      ],
    })
    const pending = await lyre('migrate:status --pending')
    expect(pending.exitCode).toBe(1)

    const pretend = await lyre('migrate --pretend --json')
    const plan = pretend.json() as { migrations: { name: string; queries: { sql: string }[] }[] }
    expect(plan.migrations).toHaveLength(3)
    expect(plan.migrations[0]?.queries[0]?.sql).toMatch(/create table .users./)
    expect(await Schema.hasTable('users')).toBe(false)

    const run = await lyre('migrate')
    expect(run.exitCode).toBe(0)
    expect(run.output).toContain('2026_01_03_000000_add_votes_to_users_table')
    expect(await Schema.hasColumns('users', ['id', 'name', 'email', 'votes'])).toBe(true)
    expect(await Schema.hasTable('posts')).toBe(true)
    expect((await lyre('migrate')).output).toContain('Nothing to migrate.')

    const seeded = await lyre('db:seed')
    expect(seeded.exitCode).toBe(0)
    expect(seeded.output).toContain('UserSeeder')
    expect(await DB.table('users').count()).toBe(2)

    const rollback = await lyre('migrate:rollback --step=1 --json')
    expect(rollback.json()).toMatchObject({
      migrations: [{ name: '2026_01_03_000000_add_votes_to_users_table' }],
    })
    expect(await Schema.hasColumn('users', 'votes')).toBe(false)
    // Rolling back a column kept the rows.
    expect(await DB.table('users').count()).toBe(2)

    await lyre('migrate --step')
    const batches = (await lyre('migrate:status --json')).json() as {
      migrations: { batch: number }[]
    }
    expect(batches.migrations.map((migration) => migration.batch)).toEqual([1, 1, 2])

    const refresh = await lyre('migrate:refresh --seed')
    expect(refresh.exitCode).toBe(0)
    expect(await DB.table('users').count()).toBe(2)

    const fresh = await lyre('migrate:fresh')
    expect(fresh.exitCode).toBe(0)
    expect(await DB.table('users').count()).toBe(0)

    const reset = await lyre('migrate:reset')
    expect(reset.exitCode).toBe(0)
    expect(await Schema.hasTable('users')).toBe(false)
    expect(await Schema.hasTable('migrations')).toBe(true)
  })

  it('lets two migrate runs at once take turns (the migration lock)', locked, async () => {
    await lyre('db:wipe')
    const migrator = db.app.make(Migrator)
    // Two migrators stand for two deploys: only the database lock keeps them apart (SQLite,
    // which has none, shares the in-process queue instead).
    const other = dialect.name === 'sqlite' ? migrator : new Migrator(db.manager, migrator.options)
    const [first, second] = await Promise.all([migrator.run(), other.run()])
    expect(first.length + second.length).toBe(3)
    expect(await DB.table('migrations').count()).toBe(3)
  })
})

describe('migrations in production', () => {
  const db = useDatabase({ name: 'sqlite' }, { basePath: fixtureApp, environment: 'production' })

  it('refuses destructive commands without --force', async () => {
    for (const command of ['migrate', 'migrate:fresh', 'migrate:rollback', 'db:wipe', 'db:seed']) {
      const result = await Lyre.call(db.app, command)
      expect(result.exitCode, command).toBe(1)
      expect(result.output + result.errorOutput).toContain('--force')
    }
    expect(await Schema.hasTable('migrations')).toBe(false)
    const forced = await Lyre.call(db.app, 'migrate --force')
    expect(forced.exitCode).toBe(0)
    expect(await Schema.hasTable('users')).toBe(true)
    // --pretend changes nothing, so it needs no confirmation.
    expect((await Lyre.call(db.app, 'migrate:rollback --pretend')).exitCode).toBe(0)
  })
})

describe('make:migration and make:seeder', () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
    Container.setInstance(undefined)
  })

  async function app() {
    const dir = mkdtempSync(join(tmpdir(), 'amphion-db-'))
    dirs.push(dir)
    const instance = Application.configure({ basePath: dir })
      .withProviders([DatabaseServiceProvider])
      .withConfig({
        database: {
          default: 'sqlite',
          connections: { sqlite: { driver: 'sqlite', database: ':memory:' } },
        },
      })
      .create()
    return { app: instance, dir }
  }

  it('guesses the table from the name', () => {
    expect(guessTable('create_posts_table')).toEqual({ table: 'posts', create: true })
    expect(guessTable('create_posts')).toEqual({ table: 'posts', create: true })
    expect(guessTable('add_votes_to_users_table')).toEqual({ table: 'users', create: false })
    expect(guessTable('remove_votes_from_users')).toEqual({ table: 'users', create: false })
    expect(guessTable('fix_things')).toBeUndefined()
  })

  it('writes migration and seeder files', async () => {
    const { app: instance, dir } = await app()
    const create = await Lyre.call(instance, 'make:migration create_flights_table --json')
    expect(create.exitCode).toBe(0)
    const [file] = readdirSync(join(dir, 'database/migrations'))
    expect(file).toMatch(/^\d{4}_\d{2}_\d{2}_\d{6}_create_flights_table\.ts$/)
    const source = readFileSync(join(dir, 'database/migrations', file as string), 'utf8')
    expect(source).toContain("Schema.create('flights'")
    expect(source).toContain("Schema.dropIfExists('flights')")

    await Lyre.call(instance, 'make:migration add_code_to_flights_table')
    const files = readdirSync(join(dir, 'database/migrations'))
    const update = readFileSync(
      join(dir, 'database/migrations', files.find((f) => f.includes('add_code')) as string),
      'utf8',
    )
    expect(update).toContain("Schema.table('flights'")

    const bad = await Lyre.call(instance, 'make:migration create_x --table=drop;table')
    expect(bad.exitCode).toBe(1)

    const seeder = await Lyre.call(instance, 'make:seeder UserSeeder')
    expect(seeder.exitCode).toBe(0)
    expect(readFileSync(join(dir, 'database/seeders/UserSeeder.ts'), 'utf8')).toContain(
      'export default class UserSeeder extends Seeder',
    )
    expect((await Lyre.call(instance, 'make:seeder ../Evil')).exitCode).toBe(1)
  })

  it('publishes the database stubs with stub:publish', async () => {
    const { app: instance, dir } = await app()
    await Lyre.call(instance, 'stub:publish')
    const stubs = readdirSync(join(dir, 'stubs'))
    expect(stubs).toContain('migration.create.stub')
    expect(stubs).toContain('seeder.stub')
    expect(stubs).toContain('controller.stub')
  })
})

describe('read and write overrides of a url connection', () => {
  it('splits the url into fields when a side overrides the host', async () => {
    const { knexConfig } = await import('../src/drivers/knex-config.ts')
    const config = {
      driver: 'pgsql' as const,
      url: 'postgres://app:s%40cret@primary.internal:5433/shop',
      read: { host: 'replica.internal' },
    }
    const read = knexConfig(config, '/', 'read').connection as Record<string, unknown>
    expect(read).toMatchObject({
      host: 'replica.internal',
      port: 5433,
      database: 'shop',
      user: 'app',
      password: 's@cret',
    })
    expect(read.connectionString).toBeUndefined()
    const write = knexConfig(config, '/', 'write').connection as Record<string, unknown>
    expect(write.connectionString).toBe(config.url)
  })
})

describe.each(dialects().filter((dialect) => dialect.name !== 'sqlite'))(
  'the migration lock with a pool of one on $name',
  (dialect) => {
    const db = useDatabase(dialect, { basePath: fixtureApp })

    it('migrates without waiting on its own pool', async () => {
      const connection = db.manager.config.connections.test as { pool?: { max?: number } }
      connection.pool = { max: 1, acquireTimeout: 5000 } as never
      await db.manager.disconnect()
      const migrator = new Migrator(db.manager, {
        paths: [join(fixtureApp, 'database/migrations')],
        table: 'migrations',
      })
      await migrator.wipe()
      expect(await migrator.run()).toHaveLength(3)
    })
  },
)

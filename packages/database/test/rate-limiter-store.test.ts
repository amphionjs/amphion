import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { RateLimiterService } from '@amphion/http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  DatabaseRateLimiterStore,
  DatabaseServiceProvider,
  Migrator,
  Schema,
} from '../src/index.ts'
import { dialects, useDatabase } from './dialects.ts'

// A scratch app inside the package, so the generated migration can import @amphion/database.
const scratchRoot = join(import.meta.dirname, '.tmp')
let scratch: string

beforeAll(async () => {
  mkdirSync(scratchRoot, { recursive: true })
  scratch = mkdtempSync(join(scratchRoot, 'app-'))
  const app = Application.configure({ basePath: scratch })
    .withProviders([DatabaseServiceProvider])
    .create()
  expect((await Lyre.call(app, 'make:rate-limit-table')).exitCode).toBe(0)
  expect((await Lyre.call(app, 'make:rate-limit-table')).exitCode).toBe(1)
  Container.setInstance(undefined)
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe('make:rate-limit-table', () => {
  it('writes one migration', () => {
    const files = readdirSync(join(scratch, 'database/migrations'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/_create_rate_limits_table\.ts$/)
  })
})

describe.each(dialects())('the rate limiter database store on $name', (dialect) => {
  const db = useDatabase(dialect)
  const store = () => new DatabaseRateLimiterStore(db.manager.connection())

  beforeEach(async () => {
    await Schema.dropIfExists('rate_limits')
    await Schema.dropIfExists('migrations')
    await new Migrator(db.manager, {
      paths: [join(scratch, 'database/migrations')],
      table: 'migrations',
    }).run()
  })

  it('counts hits in a window and starts a new one when it ends', async () => {
    const limiter = store()
    const first = await limiter.increment('k', 60, 1)
    expect(first.hits).toBe(1)
    expect((await limiter.increment('k', 60, 2)).hits).toBe(3)
    expect((await limiter.get('k'))?.resetsAt).toBe(first.resetsAt)
    await limiter.increment('short', 0.05, 1)
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(await limiter.get('short')).toBeUndefined()
    expect((await limiter.increment('short', 60, 1)).hits).toBe(1)
    await limiter.delete('k')
    expect(await limiter.get('k')).toBeUndefined()
  })

  it('gives each of many simultaneous increments its own count', async () => {
    const limiter = store()
    const results = await Promise.all(
      Array.from({ length: 20 }, () => limiter.increment('burst', 60, 1)),
    )
    // Every request sees the count its own hit made: 1 to 20, none twice.
    expect(results.map((result) => result.hits).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    )
    expect((await limiter.get('burst'))?.hits).toBe(20)
  })

  it("serves @amphion/http's RateLimiter as the `database` store", async () => {
    const service = new RateLimiterService(db.app, 'database')
    expect(await service.hit('login:ada')).toBe(1)
    expect(await service.hit('login:ada')).toBe(2)
    expect(await service.tooManyAttempts('login:ada', 2)).toBe(true)
    expect(await service.availableIn('login:ada')).toBeGreaterThan(55)
  })
})

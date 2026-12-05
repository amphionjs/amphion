import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { Migrator, Schema } from '@amphion/database'
import { HashManager } from '@amphion/hash'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import {
  AuthServiceProvider,
  OrmUserProvider,
  PasswordBroker,
  PersonalAccessToken,
} from '../src/index.ts'
import { User } from './models.ts'

// A scratch app inside the package, so the generated migration can import @amphion/database.
const scratchRoot = join(import.meta.dirname, '.tmp')
let scratch: string

beforeAll(async () => {
  mkdirSync(scratchRoot, { recursive: true })
  scratch = mkdtempSync(join(scratchRoot, 'app-'))
  const app = Application.configure({ basePath: scratch })
    .withProviders([AuthServiceProvider])
    .create()
  expect((await Lyre.call(app, 'install:api')).exitCode).toBe(0)
  expect((await Lyre.call(app, 'install:api')).exitCode).toBe(1)
  Container.setInstance(undefined)
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe('install:api', () => {
  it('writes the personal_access_tokens migration once', () => {
    const files = readdirSync(join(scratch, 'database/migrations'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/_create_personal_access_tokens_table\.ts$/)
  })
})

describe.each(dialects())('users and tokens on $name', (dialect) => {
  const db = useDatabase(dialect)
  const hasher = new HashManager({ argon: { memory: 1024, time: 1, threads: 1 } })
  const provider = () => new OrmUserProvider(User, hasher)

  beforeEach(async () => {
    db.app.instance(Symbol.for('amphion.hash.manager'), hasher)
    await Schema.dropIfExists('personal_access_tokens')
    await Schema.dropIfExists('migrations')
    await Schema.dropIfExists('users')
    await Schema.create('users', (t) => {
      t.id()
      t.string('name')
      t.string('email').unique()
      t.string('password')
      t.string('remember_token', 100).nullable()
      t.timestamps()
    })
    await new Migrator(db.manager, {
      paths: [join(scratch, 'database/migrations')],
      table: 'migrations',
    }).run()
  })

  const ada = () => User.create({ name: 'Ada', email: 'ada@example.com', password: 'secret' })

  it('finds users by credentials, never by the password', async () => {
    const user = await ada()
    const users = provider()
    expect(
      (
        await users.retrieveByCredentials({ email: 'ada@example.com', password: 'x' })
      )?.getAuthIdentifier(),
    ).toBe(user.id)
    expect(await users.retrieveByCredentials({ password: 'secret' })).toBeUndefined()
    expect(await users.retrieveByCredentials({ email: 'bob@example.com' })).toBeUndefined()
    expect(await users.validateCredentials(user, { password: 'secret' })).toBe(true)
    expect(await users.validateCredentials(user, { password: 'Secret' })).toBe(false)
    expect(await users.validateCredentials(user, {})).toBe(false)
  })

  it('stores and checks the remember token', async () => {
    const user = await ada()
    const users = provider()
    await users.updateRememberToken(user, 'r'.repeat(60))
    expect(user.isDirty()).toBe(false)
    expect((await users.retrieveByToken(user.id, 'r'.repeat(60)))?.getAuthIdentifier()).toBe(
      user.id,
    )
    expect(await users.retrieveByToken(user.id, 'x'.repeat(60))).toBeUndefined()
    expect(await users.retrieveByToken(user.id, '')).toBeUndefined()
  })

  it('creates tokens and finds them by id and secret', async () => {
    const user = await ada()
    const { accessToken, plainTextToken } = await user.createToken('cli', ['posts:read'])
    expect(accessToken.tokenable_type).toBe('User')
    const found = await PersonalAccessToken.findToken(plainTextToken)
    expect(found?.id).toBe(accessToken.id)
    expect(found?.can('posts:read')).toBe(true)
    expect(found?.can('posts:write')).toBe(false)
    expect(await PersonalAccessToken.findToken(`${accessToken.id}|wrong`)).toBeUndefined()
    expect(await PersonalAccessToken.findToken('abc|def')).toBeUndefined()
    expect(await user.tokens().count()).toBe(1)
  })
})

describe.each(dialects())('password reset tokens on $name', (dialect) => {
  const db = useDatabase(dialect)
  const hasher = new HashManager({ argon: { memory: 1024, time: 1, threads: 1 } })

  beforeEach(async () => {
    db.app.instance(Symbol.for('amphion.hash.manager'), hasher)
    await Schema.dropIfExists('password_reset_tokens')
    await Schema.dropIfExists('users')
    await Schema.create('users', (t) => {
      t.id()
      t.string('name')
      t.string('email').unique()
      t.string('password')
      t.timestamps()
    })
    // timestampTz: PostgreSQL returns it with an offset, which the broker must read.
    await Schema.create('password_reset_tokens', (t) => {
      t.string('email').primary()
      t.string('token')
      t.timestampTz('created_at').nullable()
    })
  })

  const broker = (expire = 3_600_000, throttle = 60_000) =>
    new PasswordBroker({
      provider: new OrmUserProvider(User, hasher) as never,
      connection: () => db.manager.connection(),
      table: 'password_reset_tokens',
      expire,
      throttle,
    })

  it('makes a token that works until it expires, throttled and single use', async () => {
    const user = await User.create({ name: 'Ada', email: 'ada@example.com', password: 'secret' })
    const passwords = broker()
    const token = await passwords.createToken(user)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(await passwords.tokenExists(user, token)).toBe(true)
    expect(await passwords.tokenExists(user, 'f'.repeat(64))).toBe(false)
    expect(await passwords.recentlyCreatedToken(user)).toBe(true)
    expect(await broker(3_600_000, 0).recentlyCreatedToken(user)).toBe(false)
    expect(await broker(-1).tokenExists(user, token)).toBe(false)
    await passwords.deleteToken(user)
    expect(await passwords.tokenExists(user, token)).toBe(false)
  })
})

import { randomBytes } from 'node:crypto'
import { Application, Container } from '@amphion/core'
import knexFactory from 'knex'
import { afterAll, beforeAll } from 'vitest'
import {
  type ConnectionConfig,
  type DatabaseConfig,
  DatabaseManager,
  DatabaseServiceProvider,
} from '../src/index.ts'

/** A database the suite runs against. */
export interface Dialect {
  name: 'sqlite' | 'pgsql' | 'mysql'
  /** The connection settings, before the per-file schema or database is chosen. */
  url?: string
}

/**
 * The databases to test: SQLite always; PostgreSQL and MySQL when `DB_PG_URL` / `DB_MYSQL_URL`
 * are set (`pnpm db:up`, then `pnpm test:db`). In CI both are required, so a missing URL fails
 * instead of skipping silently. MySQL needs a user that may create databases (root).
 */
export function dialects(): Dialect[] {
  const list: Dialect[] = [{ name: 'sqlite' }]
  const pg = process.env.DB_PG_URL
  const mysql = process.env.DB_MYSQL_URL
  if (process.env.CI && (!pg || !mysql)) {
    throw new Error('CI must set DB_PG_URL and DB_MYSQL_URL so every dialect is tested.')
  }
  if (pg) list.push({ name: 'pgsql', url: pg })
  if (mysql) list.push({ name: 'mysql', url: mysql })
  return list
}

/** A test database for one file: its own PostgreSQL schema or MySQL database, dropped afterwards. */
async function createIsolated(
  dialect: Dialect,
): Promise<{ config: ConnectionConfig; drop(): Promise<void> }> {
  if (dialect.name === 'sqlite') {
    return { config: { driver: 'sqlite', database: ':memory:' }, async drop() {} }
  }
  const name = `t_${randomBytes(6).toString('hex')}`
  const client = dialect.name === 'pgsql' ? 'pg' : 'mysql2'
  const admin = knexFactory({ client, connection: dialect.url as string, pool: { min: 0, max: 1 } })
  if (dialect.name === 'pgsql') {
    await admin.raw(`create schema "${name}"`)
  } else {
    await admin.raw(`create database \`${name}\``)
  }
  await admin.destroy()
  const config: ConnectionConfig =
    dialect.name === 'pgsql'
      ? { driver: 'pgsql', url: dialect.url, schema: name }
      : { driver: 'mysql', url: dialect.url?.replace(/\/[^/?]*(\?|$)/, `/${name}$1`) }
  return {
    config,
    async drop() {
      const cleanup = knexFactory({
        client,
        connection: dialect.url as string,
        pool: { min: 0, max: 1 },
      })
      await cleanup.raw(
        dialect.name === 'pgsql' ? `drop schema "${name}" cascade` : `drop database \`${name}\``,
      )
      await cleanup.destroy()
    },
  }
}

/** An app with the database provider, connected to the dialect's test database. */
export interface TestDatabase {
  app: Application
  manager: DatabaseManager
}

/**
 * Sets up an app with `DatabaseServiceProvider` on a fresh database for the current `describe`
 * block, and tears it down after. Read `db.app` / `db.manager` inside tests.
 */
export function useDatabase(
  dialect: Dialect,
  options: { basePath?: string; environment?: string; config?: Partial<DatabaseConfig> } = {},
): TestDatabase {
  const extra = options.config ?? {}
  const state = {} as TestDatabase
  let drop: (() => Promise<void>) | undefined
  beforeAll(async () => {
    const isolated = await createIsolated(dialect)
    drop = isolated.drop
    const app = Application.configure({ basePath: options.basePath ?? process.cwd() })
      .withProviders([DatabaseServiceProvider])
      .withConfig({
        database: {
          default: 'test',
          connections: { test: isolated.config, ...extra.connections },
          ...(extra.migrations ? { migrations: extra.migrations } : {}),
        },
      })
      .withEnvironment(options.environment ?? 'testing')
      .create()
    await app.boot()
    state.app = app
    state.manager = app.make(DatabaseManager)
  })
  afterAll(async () => {
    await state.app?.terminate()
    Container.setInstance(undefined)
    await drop?.()
  })
  return state
}

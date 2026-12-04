import { createRequire } from 'node:module'
import { isAbsolute, resolve } from 'node:path'
import type { Knex } from 'knex'
import type { ConnectionConfig, HostConfig, ServerConnectionConfig } from '../config.ts'
import { NodeSqliteClient } from './sqlite-client.ts'

const require = createRequire(import.meta.url)

// PostgreSQL type ids whose text the driver would otherwise turn into JavaScript values.
const PG_DATE = 1082
const PG_TIME = 1083
const PG_TIMESTAMP = 1114
const PG_TIMESTAMPTZ = 1184
const PG_TIMETZ = 1266
const PG_INT8 = 20

interface PgTypes {
  getTypeParser(oid: number, format?: string): unknown
}

/**
 * Type parsers for one PostgreSQL connection, so every driver returns the same thing:
 * - dates and times stay strings (the ORM's casts turn them into Temporal values), instead of
 *   `Date` objects in the server's local time zone;
 * - `bigint` (also `count(*)`) is a number when it fits, as with MySQL, else a string.
 * `numeric` stays a string, as in every driver, so no precision is lost.
 */
function pgTypes(): { getTypeParser(oid: number, format?: string): unknown } {
  const { types } = require('pg') as { types: PgTypes }
  const keep = (value: string): string => value
  const int8 = (value: string): number | string => {
    const number = Number(value)
    return Number.isSafeInteger(number) ? number : value
  }
  return {
    getTypeParser(oid: number, format?: string): unknown {
      if (format !== 'binary') {
        if (
          oid === PG_DATE ||
          oid === PG_TIME ||
          oid === PG_TIMESTAMP ||
          oid === PG_TIMESTAMPTZ ||
          oid === PG_TIMETZ
        ) {
          return keep
        }
        if (oid === PG_INT8) return int8
      }
      return types.getTypeParser(oid, format)
    },
  }
}

/** The fields of a connection URL: `postgres://user:pass@host:5432/db`. */
function fromUrl(url: string): HostConfig {
  const parsed = new URL(url)
  return {
    host: parsed.hostname,
    ...(parsed.port ? { port: Number(parsed.port) } : {}),
    ...(parsed.pathname.length > 1
      ? { database: decodeURIComponent(parsed.pathname.slice(1)) }
      : {}),
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
  }
}

/**
 * The settings of one side of a connection. A `read` or `write` override that changes the host
 * (or the port, database or user) without a `url` of its own replaces those fields of the main
 * `url`, which is split into fields first, as in Laravel.
 */
function hostSettings(config: ServerConnectionConfig, side: HostConfig | undefined): HostConfig {
  if (side === undefined) return config
  if (side.url) return { ...config, ...side }
  const overridesHost =
    side.host !== undefined ||
    side.port !== undefined ||
    side.database !== undefined ||
    side.username !== undefined ||
    side.password !== undefined
  if (!overridesHost || !config.url) return { ...config, ...side }
  const { url: _url, ...rest } = config
  return { ...rest, ...fromUrl(config.url), ...side, url: undefined }
}

function serverConnection(
  config: ServerConnectionConfig,
  side: HostConfig | undefined,
): Record<string, unknown> {
  const host = hostSettings(config, side)
  const ssl = config.ssl === true ? {} : config.ssl
  const base: Record<string, unknown> =
    host.url !== undefined && host.url !== ''
      ? config.driver === 'pgsql'
        ? { connectionString: host.url }
        : { uri: host.url }
      : {
          host: host.host ?? '127.0.0.1',
          port: host.port ?? (config.driver === 'pgsql' ? 5432 : 3306),
          database: host.database,
          user: host.username,
          password: host.password,
        }
  if (ssl !== undefined && ssl !== false) base.ssl = ssl
  if (config.driver === 'pgsql') {
    return { ...base, types: pgTypes(), options: '-c TimeZone=UTC' }
  }
  return {
    ...base,
    charset: config.charset ?? 'utf8mb4',
    // Dates as strings (the ORM casts them), big numbers as numbers when they fit.
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    timezone: 'Z',
  }
}

/** The Knex configuration of one side (read or write) of a connection. */
export function knexConfig(
  config: ConnectionConfig,
  basePath: string,
  side?: 'read' | 'write',
): Knex.Config {
  // Knex adds the SQL with every binding value to driver errors unless told not to.
  const common = { compileSqlOnError: false, log: { warn() {}, deprecate() {} } }
  if (config.driver === 'sqlite') {
    const file =
      config.database === ':memory:' || isAbsolute(config.database)
        ? config.database
        : resolve(basePath, config.database)
    return {
      ...common,
      client: NodeSqliteClient as never,
      connection: { filename: file, foreignKeys: config.foreignKeyConstraints !== false } as never,
      useNullAsDefault: true,
    }
  }
  const pool = config.pool ?? {}
  return {
    ...common,
    client: config.driver === 'pgsql' ? 'pg' : 'mysql2',
    connection: serverConnection(config, side === undefined ? undefined : config[side]) as never,
    ...(config.driver === 'pgsql' && config.schema ? { searchPath: [config.schema] } : {}),
    pool: {
      min: pool.min ?? 0,
      max: pool.max ?? 10,
      ...(config.driver === 'mysql'
        ? {
            // Run every session in UTC, so NOW() and CURRENT_TIMESTAMP match stored values.
            afterCreate(
              connection: { query(sql: string, done: (error?: Error) => void): void },
              done: (error: Error | undefined, connection: unknown) => void,
            ) {
              connection.query("SET time_zone = '+00:00'", (error) => done(error, connection))
            },
          }
        : {}),
    },
    acquireConnectionTimeout: pool.acquireTimeout ?? 60_000,
  }
}

/** The database drivers Amphion supports. */
export type DatabaseDriver = 'sqlite' | 'pgsql' | 'mysql'

/** Pool sizes, passed to the pool of each connection. SQLite always uses one connection. */
export interface PoolConfig {
  min?: number
  max?: number
  /** Milliseconds to wait for a free connection before failing. Default 60 000. */
  acquireTimeout?: number
}

/** Host settings shared by the main connection and its `read` / `write` overrides. */
export interface HostConfig {
  /** A connection URL (`postgres://user:pass@host:5432/db`). Wins over the separate fields. */
  url?: string | undefined
  host?: string | undefined
  port?: number | undefined
  database?: string | undefined
  username?: string | undefined
  password?: string | undefined
}

/** One SQLite database file. */
export interface SqliteConnectionConfig {
  driver: 'sqlite'
  /** Path to the database file, or `':memory:'`. */
  database: string
  /** Enforce foreign keys (`PRAGMA foreign_keys = ON`). Default true, as in Laravel. */
  foreignKeyConstraints?: boolean
}

/** A PostgreSQL or MySQL connection. */
export interface ServerConnectionConfig extends HostConfig {
  driver: 'pgsql' | 'mysql'
  /** PostgreSQL `search_path`. Default `public`. */
  schema?: string
  /** MySQL character set. Default `utf8mb4`. */
  charset?: string
  /** TLS options passed to the driver (`{ rejectUnauthorized: true, ca }`), or `true`. */
  ssl?: boolean | Record<string, unknown>
  pool?: PoolConfig
  /**
   * Read replicas. Selects run on a read connection, everything else on the write one.
   * Each side overrides the main settings: `read: { host: 'replica.internal' }`.
   */
  read?: HostConfig
  write?: HostConfig
  /**
   * After a write in a request, run the rest of that request's reads on the write connection,
   * so a user sees what they just saved. Default false, as in Laravel.
   */
  sticky?: boolean
}

export type ConnectionConfig = SqliteConnectionConfig | ServerConnectionConfig

/** `config/database.ts`. */
export interface DatabaseConfig {
  /** The connection used when none is named. */
  default: string
  connections: Record<string, ConnectionConfig>
  migrations?: {
    /** The table that records which migrations ran. Default `migrations`. */
    table?: string
  }
}

/**
 * Types `config/database.ts`, like the other `define*Config` helpers:
 *
 * ```ts
 * // config/database.ts
 * import { defineDatabaseConfig } from '@amphion/database'
 * import env from '#bootstrap/env.ts'
 *
 * export default defineDatabaseConfig({
 *   default: env.get('DB_CONNECTION'),
 *   connections: {
 *     sqlite: { driver: 'sqlite', database: 'database/database.sqlite' },
 *     pgsql: { driver: 'pgsql', url: env.get('DB_URL') },
 *   },
 * })
 * ```
 */
export function defineDatabaseConfig<const T extends DatabaseConfig>(config: T): T {
  return config
}

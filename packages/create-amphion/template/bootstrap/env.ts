// Typed, validated environment variables. Boot fails with one clear error if any is invalid.
import { Env } from '@amphion/core'

export default Env.create(new URL('..', import.meta.url), {
  APP_NAME: Env.string().default('Amphion'),
  APP_ENV: Env.enum(['local', 'testing', 'production'] as const).default('local'),
  APP_DEBUG: Env.boolean().default(false),
  APP_URL: Env.url().optional(),
  // Optional on purpose: a server reports a missing key (with the command that creates one),
  // and lyre commands such as key:generate run without one.
  APP_KEY: Env.string().optional(),
  APP_PREVIOUS_KEYS: Env.string().optional(),
  PORT: Env.number().default(3000),

  // The database (config/database.ts). SQLite needs no server: the file is created on first use.
  DB_CONNECTION: Env.enum(['sqlite', 'pgsql', 'mysql'] as const).default('sqlite'),
  DB_DATABASE: Env.string().default('database/database.sqlite'),
  DB_URL: Env.string().optional(),

  // Sessions (config/session.ts). `database` uses the sessions table: node lyre.ts migrate.
  SESSION_DRIVER: Env.enum(['database', 'cookie', 'memory'] as const).default('database'),
  SESSION_LIFETIME: Env.string().default('120m'),
})

// Typed, validated environment variables. Boot fails with one clear error if any is invalid.
import { Env } from '@amphion/core'

export default Env.create(new URL('..', import.meta.url), {
  APP_NAME: Env.string().default('Amphion Playground'),
  APP_ENV: Env.enum(['local', 'testing', 'production'] as const).default('local'),
  APP_DEBUG: Env.boolean().default(false),
  APP_URL: Env.url().optional(),
  // Optional here on purpose: the encrypter reports a missing key (E_MISSING_APP_KEY, with the
  // command that creates one) when it is first used, and key:generate can run without a key.
  APP_KEY: Env.string().optional(),
  APP_PREVIOUS_KEYS: Env.string().optional(),
  PORT: Env.number().default(3000),

  // The database (config/database.ts). SQLite needs no server: the file is created on first use.
  DB_CONNECTION: Env.enum(['sqlite', 'pgsql', 'mysql'] as const).default('sqlite'),
  DB_DATABASE: Env.string().default('database/database.sqlite'),
  DB_URL: Env.string().optional(),

  // Sessions (config/session.ts). `database` needs the sessions table: node lyre.ts migrate.
  SESSION_DRIVER: Env.enum(['database', 'cookie', 'memory'] as const).default('database'),
  SESSION_LIFETIME: Env.string().default('120m'),

  // Rendering pages on the server (config/inertia.ts), from the SSR build when there is one.
  INERTIA_SSR: Env.boolean().default(true),

  // Logging in with GitHub (config/services.ts). Optional: the button shows once both are set.
  GITHUB_CLIENT_ID: Env.string().optional(),
  GITHUB_CLIENT_SECRET: Env.string().optional(),
})

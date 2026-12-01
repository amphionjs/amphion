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
})

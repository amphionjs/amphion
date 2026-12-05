import { defineConfig } from 'vitest/config'

// Tests run with their own settings, like Laravel's phpunit.xml: sessions in memory, so they need
// no sessions table, and an in-memory SQLite database.
export default defineConfig({
  test: {
    env: {
      APP_ENV: 'testing',
      SESSION_DRIVER: 'memory',
      DB_DATABASE: ':memory:',
    },
  },
})

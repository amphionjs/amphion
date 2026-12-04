import { defineDatabaseConfig } from '@amphion/database'
import env from '#bootstrap/env.ts'

// The database connections. DB.table() and the models use `default` unless told otherwise.
// Read it with config('database.default'). Values from .env come through bootstrap/env.ts.
export default defineDatabaseConfig({
  default: env.get('DB_CONNECTION'),

  connections: {
    sqlite: {
      driver: 'sqlite',
      // Relative to the app's folder. ':memory:' keeps everything in memory (tests).
      database: env.get('DB_DATABASE'),
    },
    pgsql: {
      driver: 'pgsql',
      url: env.get('DB_URL'),
    },
    mysql: {
      driver: 'mysql',
      url: env.get('DB_URL'),
    },
  },

  migrations: {
    table: 'migrations',
  },
})

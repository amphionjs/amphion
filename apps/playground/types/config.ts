// Types `config('app.name')` and friends. Add one line per file in config/.
import type app from '#config/app.ts'
import type database from '#config/database.ts'
import type hashing from '#config/hashing.ts'
import type session from '#config/session.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    database: typeof database
    hashing: typeof hashing
    session: typeof session
  }
}

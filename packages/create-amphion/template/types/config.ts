// Types `config('app.name')` and friends. make:config adds a line for each new config file.
import type app from '#config/app.ts'
import type auth from '#config/auth.ts'
import type database from '#config/database.ts'
import type hashing from '#config/hashing.ts'
import type session from '#config/session.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    auth: typeof auth
    database: typeof database
    hashing: typeof hashing
    session: typeof session
  }
}

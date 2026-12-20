// Types `config('app.name')` and friends. Add one line per file in config/.
import type app from '#config/app.ts'
import type auth from '#config/auth.ts'
import type database from '#config/database.ts'
import type hashing from '#config/hashing.ts'
import type inertia from '#config/inertia.ts'
import type services from '#config/services.ts'
import type session from '#config/session.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    auth: typeof auth
    database: typeof database
    hashing: typeof hashing
    inertia: typeof inertia
    services: typeof services
    session: typeof session
  }
}

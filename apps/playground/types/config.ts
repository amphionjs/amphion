// Types `config('app.name')` and friends. Add one line per file in config/.
import type app from '#config/app.ts'
import type database from '#config/database.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    database: typeof database
  }
}

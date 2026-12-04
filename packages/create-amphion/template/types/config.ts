// Types `config('app.name')` and friends. make:config adds a line for each new config file.
import type app from '#config/app.ts'
import type database from '#config/database.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    database: typeof database
  }
}

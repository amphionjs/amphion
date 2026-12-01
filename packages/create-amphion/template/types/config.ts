// Types `config('app.name')` and friends. make:config adds a line for each new config file.
import type app from '#config/app.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
  }
}

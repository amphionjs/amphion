import { existsSync, readdirSync } from 'node:fs'
import { GeneratorCommand } from '@amphion/cli'
import { AUTH_STUBS } from '../stubs.ts'

/** `2026_12_05_093000`, in UTC, like the migration generator. */
function timestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}_${pad(date.getUTCMonth() + 1)}_${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

/**
 * `install:api` prepares API token authentication, like Laravel 11's command: it writes the
 * `personal_access_tokens` migration. Routes in routes/api.ts then use `auth:api`.
 */
export default class InstallApiCommand extends GeneratorCommand {
  static signature = 'install:api'
  static description = 'Create the migration for API tokens (personal_access_tokens)'
  static stubs: Readonly<Record<string, string>> = AUTH_STUBS

  handle(): void {
    const name = 'create_personal_access_tokens_table'
    const folder = this.app.databasePath('migrations')
    if (existsSync(folder) && readdirSync(folder).some((file) => file.endsWith(`_${name}.ts`))) {
      this.fail('The personal_access_tokens migration already exists.')
    }
    this.writeFromStub(
      'migration.personal-access-tokens',
      `database/migrations/${timestamp(new Date())}_${name}.ts`,
      {},
      { type: 'Migration' },
    )
    if (!this.wantsJson()) {
      this.info('Next: run node lyre.ts migrate, extend Authenticatable in your User model,')
      this.info("and protect API routes with .middleware('auth:api').")
    }
    this.report()
  }
}

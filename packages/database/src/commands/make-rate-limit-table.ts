import { existsSync, readdirSync } from 'node:fs'
import { GeneratorCommand } from '@amphion/cli'
import { DATABASE_STUBS } from '../stubs.ts'

/** `2026_12_05_093000`, in UTC, like the migration generator. */
function timestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}_${pad(date.getUTCMonth() + 1)}_${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

/**
 * `make:rate-limit-table` writes the migration of the `rate_limits` table, for the rate
 * limiter's `database` store (`rateLimiter: { store: 'database' }` in config/http.ts).
 */
export default class MakeRateLimitTableCommand extends GeneratorCommand {
  static signature = 'make:rate-limit-table'
  static description = "Create a migration for the rate limiter's database table"
  static stubs: Readonly<Record<string, string>> = DATABASE_STUBS

  handle(): void {
    const name = 'create_rate_limits_table'
    const folder = this.app.databasePath('migrations')
    if (existsSync(folder) && readdirSync(folder).some((file) => file.endsWith(`_${name}.ts`))) {
      this.fail('Migration already exists.')
    }
    this.writeFromStub(
      'migration.rate-limit-table',
      `database/migrations/${timestamp(new Date())}_${name}.ts`,
      {},
      { type: 'Migration' },
    )
    this.report()
  }
}

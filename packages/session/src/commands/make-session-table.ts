import { existsSync, readdirSync } from 'node:fs'
import { GeneratorCommand } from '@amphion/cli'
import type { ConfigPath } from '@amphion/core'
import { SESSION_STUBS } from '../stubs.ts'

/** `2026_12_05_093000`, in UTC, like the migration generator. */
function timestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}_${pad(date.getUTCMonth() + 1)}_${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

/** `make:session-table` writes the migration of the `database` session driver's table. */
export default class MakeSessionTableCommand extends GeneratorCommand {
  static signature = 'make:session-table'
  static description = 'Create a migration for the session database table'
  static stubs: Readonly<Record<string, string>> = SESSION_STUBS

  handle(): void {
    const configured: unknown = this.app.config.get('session.table' as ConfigPath)
    const table = typeof configured === 'string' && configured !== '' ? configured : 'sessions'
    if (!/^[A-Za-z_][\w]*$/.test(table)) this.fail(`"${table}" is not a valid table name.`)
    const name = `create_${table}_table`
    const folder = this.app.databasePath('migrations')
    if (existsSync(folder) && readdirSync(folder).some((file) => file.endsWith(`_${name}.ts`))) {
      this.fail('Migration already exists.')
    }
    this.writeFromStub(
      'migration.session-table',
      `database/migrations/${timestamp(new Date())}_${name}.ts`,
      { table },
      { type: 'Migration' },
    )
    this.report()
  }
}

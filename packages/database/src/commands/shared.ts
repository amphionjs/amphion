import type { Command } from '@amphion/cli'
import type { MigrationResult } from '../migrations/migrator.ts'

/** Prints migration results in Laravel's style, or as JSON with `--json`. */
export function printMigrations(
  command: Command,
  results: readonly MigrationResult[],
  options: { heading: string; empty: string; pretend?: boolean },
): void {
  if (command.wantsJson()) {
    command.json({
      migrations: results.map((result) =>
        options.pretend
          ? { name: result.name, queries: result.queries ?? [] }
          : { name: result.name, time: result.time },
      ),
      ...(options.pretend ? { pretend: true } : {}),
    })
    return
  }
  if (results.length === 0) {
    command.info(options.empty)
    return
  }
  command.info(options.heading)
  command.newLine()
  for (const result of results) {
    if (options.pretend) {
      command.line(result.name, 'bold')
      for (const query of result.queries ?? []) command.line(`  ⇂ ${query.sql}`, 'gray')
      continue
    }
    command.output.twoColumn(result.name, `${result.time}ms DONE`)
  }
  command.newLine()
}

/** `--database=` as a connection name, or undefined for the default one. */
export function databaseOption(command: Command): string | undefined {
  const value = command.option<string | null>('database')
  return value === null || value === '' ? undefined : value
}

/** Runs `db:seed` after a migrate command when `--seed` is set. */
export async function seedIfAsked(command: Command): Promise<number> {
  if (command.option('seed') !== true) return 0
  const seeder = command.option<string | null>('seeder')
  const args = ['--force', ...(seeder ? [`--class=${seeder}`] : [])]
  const database = databaseOption(command)
  if (database) args.push(`--database=${database}`)
  return command.call('db:seed', args)
}

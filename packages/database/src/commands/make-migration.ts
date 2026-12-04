import { GeneratorCommand } from '@amphion/cli'
import { Str } from '@amphion/core'
import { DATABASE_STUBS } from '../stubs.ts'

/** `2026_12_04_093000`, in UTC. */
function timestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}_${pad(date.getUTCMonth() + 1)}_${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

/**
 * Guesses the table from the migration's name, as Laravel does: `create_posts_table` creates
 * `posts`; `add_votes_to_users_table` changes `users`.
 */
export function guessTable(name: string): { table: string; create: boolean } | undefined {
  const create = /^create_(\w+?)(?:_table)?$/.exec(name)
  if (create?.[1]) return { table: create[1], create: true }
  const change = /_(?:to|from|in)_(\w+?)(?:_table)?$/.exec(name)
  if (change?.[1]) return { table: change[1], create: false }
  return undefined
}

/** `make:migration create_posts_table` writes a timestamped file in database/migrations. */
export default class MakeMigrationCommand extends GeneratorCommand {
  static signature = `make:migration
    {name : The name of the migration, such as create_posts_table}
    {--create= : The table to be created}
    {--table= : The table to change}`
  static description = 'Create a new migration file'
  static stubs: Readonly<Record<string, string>> = DATABASE_STUBS

  handle(): void {
    const name = Str.snake(this.argument('name').trim()).replace(/[^a-z0-9_]/g, '_')
    if (!/^[a-z][a-z0-9_]*$/.test(name))
      this.fail(`"${this.argument('name')}" is not a valid migration name.`)
    const create = this.option<string | null>('create')
    const table = this.option<string | null>('table')
    const guessed = create === null && table === null ? guessTable(name) : undefined
    const target = create ?? table ?? guessed?.table
    const stub =
      target === undefined
        ? 'migration'
        : create !== null || guessed?.create
          ? 'migration.create'
          : 'migration.update'
    if (target !== undefined && !/^[A-Za-z_][\w.]*$/.test(target)) {
      this.fail(`"${target}" is not a valid table name.`)
    }
    this.writeFromStub(
      stub,
      `database/migrations/${timestamp(new Date())}_${name}.ts`,
      { table: target ?? '' },
      { type: 'Migration' },
    )
    this.report()
  }
}

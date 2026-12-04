import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption, printMigrations } from './shared.ts'

/** `migrate:reset`: rolls back every migration. */
export default class MigrateResetCommand extends Command {
  static signature = `migrate:reset
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--pretend : Print the SQL instead of running it}`
  static description = 'Roll back all database migrations'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    const pretend = this.option('pretend') === true
    if (!pretend && !(await this.confirmToProceed())) return 1
    migrator.usingConnection(databaseOption(this))
    const results = await migrator.reset({ pretend })
    printMigrations(this, results, {
      heading: pretend ? 'The migrations would roll back:' : 'Rolling back migrations.',
      empty: 'Nothing to rollback.',
      pretend,
    })
    return 0
  }
}

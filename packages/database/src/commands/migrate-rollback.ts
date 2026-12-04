import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption, printMigrations } from './shared.ts'

/** `migrate:rollback`: undoes the last batch of migrations. */
export default class MigrateRollbackCommand extends Command {
  static signature = `migrate:rollback
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--pretend : Print the SQL instead of running it}
    {--step= : The number of migrations to roll back}
    {--batch= : The batch of migrations to roll back}`
  static description = 'Roll back the last database migration'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    const pretend = this.option('pretend') === true
    if (!pretend && !(await this.confirmToProceed())) return 1
    const step = Number(this.option<string | null>('step') ?? 0)
    const batch = this.option<string | null>('batch')
    if (!Number.isInteger(step) || step < 0) this.fail('--step must be a whole number.')
    if (batch !== null && !/^\d+$/.test(batch)) this.fail('--batch must be a whole number.')
    migrator.usingConnection(databaseOption(this))
    const results = await migrator.rollback({
      pretend,
      ...(step > 0 ? { step } : {}),
      ...(batch !== null ? { batch: Number(batch) } : {}),
    })
    printMigrations(this, results, {
      heading: pretend ? 'The migrations would roll back:' : 'Rolling back migrations.',
      empty: 'Nothing to rollback.',
      pretend,
    })
    return 0
  }
}

import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption, printMigrations, seedIfAsked } from './shared.ts'

/** `migrate:refresh`: rolls back every migration (or the last `--step`), then migrates again. */
export default class MigrateRefreshCommand extends Command {
  static signature = `migrate:refresh
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--step= : The number of migrations to roll back and re-run}
    {--seed : Run the database seeder afterwards}
    {--seeder= : The seeder class to run with --seed}`
  static description = 'Reset and re-run all migrations'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    if (!(await this.confirmToProceed())) return 1
    const step = Number(this.option<string | null>('step') ?? 0)
    if (!Number.isInteger(step) || step < 0) this.fail('--step must be a whole number.')
    migrator.usingConnection(databaseOption(this))
    const rolledBack = step > 0 ? await migrator.rollback({ step }) : await migrator.reset()
    const migrated = await migrator.run()
    if (this.wantsJson()) {
      this.json({
        rolledBack: rolledBack.map((result) => result.name),
        migrations: migrated.map((result) => ({ name: result.name, time: result.time })),
      })
    } else {
      printMigrations(this, rolledBack, {
        heading: 'Rolling back migrations.',
        empty: 'Nothing to rollback.',
      })
      printMigrations(this, migrated, {
        heading: 'Running migrations.',
        empty: 'Nothing to migrate.',
      })
    }
    return seedIfAsked(this)
  }
}

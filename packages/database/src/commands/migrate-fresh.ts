import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption, printMigrations, seedIfAsked } from './shared.ts'

/** `migrate:fresh`: drops every table, then runs all migrations. */
export default class MigrateFreshCommand extends Command {
  static signature = `migrate:fresh
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--drop-views : Drop all views too}
    {--step : Give each migration its own batch}
    {--seed : Run the database seeder afterwards}
    {--seeder= : The seeder class to run with --seed}`
  static description = 'Drop all tables and re-run all migrations'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    if (!(await this.confirmToProceed())) return 1
    migrator.usingConnection(databaseOption(this))
    await migrator.wipe({ views: this.option('drop-views') === true })
    if (!this.wantsJson()) this.info('Dropping all tables.')
    const results = await migrator.run({ step: this.option('step') === true })
    printMigrations(this, results, { heading: 'Running migrations.', empty: 'Nothing to migrate.' })
    return seedIfAsked(this)
  }
}

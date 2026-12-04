import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption, printMigrations, seedIfAsked } from './shared.ts'

/** `migrate`: runs the migrations that have not run yet. */
export default class MigrateCommand extends Command {
  static signature = `migrate
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--pretend : Print the SQL instead of running it}
    {--step : Give each migration its own batch, so each can be rolled back alone}
    {--seed : Run the database seeder afterwards}
    {--seeder= : The seeder class to run with --seed}`
  static description = 'Run the database migrations'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    const pretend = this.option('pretend') === true
    if (!pretend && !(await this.confirmToProceed())) return 1
    migrator.usingConnection(databaseOption(this))
    const results = await migrator.run({ pretend, step: this.option('step') === true })
    printMigrations(this, results, {
      heading: pretend ? 'The pending migrations would run:' : 'Running migrations.',
      empty: 'Nothing to migrate.',
      pretend,
    })
    return pretend ? 0 : seedIfAsked(this)
  }
}

import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption } from './shared.ts'

/** `db:wipe`: drops every table (and with `--drop-views`, every view). */
export default class DbWipeCommand extends Command {
  static signature = `db:wipe
    {--database= : The database connection to use}
    {--force : Run in production without asking}
    {--drop-views : Drop all views too}`
  static description = 'Drop all tables and views'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    if (!(await this.confirmToProceed())) return 1
    migrator.usingConnection(databaseOption(this))
    await migrator.wipe({ views: this.option('drop-views') === true })
    if (this.wantsJson()) this.json({ wiped: migrator.connection().name })
    else this.info('Dropped all tables successfully.')
    return 0
  }
}

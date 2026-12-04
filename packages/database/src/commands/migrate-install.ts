import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption } from './shared.ts'

/** `migrate:install`: creates the migrations table. */
export default class MigrateInstallCommand extends Command {
  static signature = `migrate:install
    {--database= : The database connection to use}`
  static description = 'Create the migration repository'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<void> {
    migrator.usingConnection(databaseOption(this))
    await migrator.createRepository()
    if (this.wantsJson()) this.json({ table: migrator.options.table })
    else this.info('Migration table created successfully.')
  }
}

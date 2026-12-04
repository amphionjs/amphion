import { Command } from '@amphion/cli'
import { Migrator } from '../migrations/migrator.ts'
import { databaseOption } from './shared.ts'

/** `migrate:status`: lists every migration and whether it ran. */
export default class MigrateStatusCommand extends Command {
  static signature = `migrate:status
    {--database= : The database connection to use}
    {--pending : Only list pending migrations, and exit with 1 when there are any}`
  static description = 'Show the status of each migration'
  static methods: { handle: readonly [typeof Migrator] } = { handle: [Migrator] }

  async handle(migrator: Migrator): Promise<number> {
    migrator.usingConnection(databaseOption(this))
    const onlyPending = this.option('pending') === true
    const all = await migrator.status()
    const list = onlyPending ? all.filter((migration) => !migration.ran) : all
    if (this.wantsJson()) {
      this.json({ migrations: list })
    } else if (list.length === 0) {
      this.info(onlyPending ? 'No pending migrations.' : 'No migrations found.')
    } else {
      this.newLine()
      this.output.twoColumn('Migration name', 'Batch / Status')
      for (const migration of list) {
        this.output.twoColumn(
          migration.name,
          migration.ran ? `[${migration.batch}] Ran` : 'Pending',
        )
      }
      this.newLine()
    }
    return onlyPending && list.length > 0 ? 1 : 0
  }
}

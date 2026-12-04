import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { Command, parseClassName } from '@amphion/cli'
import { DatabaseManager } from '../manager.ts'
import { runSeeder, Seeder, type SeederClass } from '../seeders/seeder.ts'
import { databaseOption } from './shared.ts'

/** `db:seed`: runs `database/seeders/DatabaseSeeder.ts`, or the seeder given with `--class`. */
export default class DbSeedCommand extends Command {
  static signature = `db:seed
    {class? : The seeder to run (default DatabaseSeeder)}
    {--class= : The seeder to run}
    {--database= : The database connection to use}
    {--force : Run in production without asking}`
  static description = 'Seed the database with records'
  static methods: { handle: readonly [typeof DatabaseManager] } = { handle: [DatabaseManager] }

  async handle(manager: DatabaseManager): Promise<number> {
    if (!(await this.confirmToProceed())) return 1
    const name =
      this.argument<string | null>('class') ??
      this.option<string | null>('class') ??
      'DatabaseSeeder'
    const { path, className } = parseClassName(name.replace(/^Database[\\/]Seeders[\\/]/, ''))
    const base = this.app.databasePath('seeders', path)
    const file = ['.ts', '.js', '.mjs'].map((extension) => base + extension).find(existsSync)
    if (file === undefined) {
      this.fail(`Seeder [${className}] was not found in database/seeders.`)
    }
    const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
    const Class = module.default
    if (typeof Class !== 'function' || !(Class.prototype instanceof Seeder)) {
      this.fail(`database/seeders/${path} must export a default class that extends Seeder.`)
    }

    const database = databaseOption(this)
    const previous = manager.getDefaultConnection()
    if (database) manager.setDefaultConnection(database)
    const seeded: { name: string; time: number }[] = []
    try {
      if (!this.wantsJson()) this.info('Seeding database.')
      await runSeeder(Class as SeederClass, this.app, (seeder, state, time) => {
        if (state === 'done') {
          seeded.push({ name: seeder, time: time ?? 0 })
          if (!this.wantsJson()) this.output.twoColumn(seeder, `${time}ms DONE`)
        }
      })
    } finally {
      manager.setDefaultConnection(previous)
    }
    if (this.wantsJson()) this.json({ seeded })
    return 0
  }
}

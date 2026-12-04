import { GeneratorCommand, parseClassName } from '@amphion/cli'
import { DATABASE_STUBS } from '../stubs.ts'

/** `make:seeder UserSeeder` writes database/seeders/UserSeeder.ts. */
export default class MakeSeederCommand extends GeneratorCommand {
  static signature = `make:seeder
    {name : The name of the seeder}
    {--force : Overwrite the seeder if it already exists}`
  static description = 'Create a new seeder class'
  static stubs: Readonly<Record<string, string>> = DATABASE_STUBS

  handle(): void {
    const name = parseClassName(this.argument('name'))
    this.writeFromStub(
      'seeder',
      `database/seeders/${name.path}.ts`,
      { className: name.className },
      { type: 'Seeder', force: this.option('force') === true },
    )
    this.report()
  }
}

import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:test Users` writes tests/Feature/Users.test.ts (`--unit`: tests/Unit). */
export default class MakeTestCommand extends GeneratorCommand {
  static signature = `make:test
    {name : The name of the test}
    {--u|unit : Create a unit test instead of a feature test}
    {--force : Overwrite the test if it already exists}`
  static description = 'Create a new test file (Vitest)'

  handle(): void {
    const name = parseClassName(this.argument('name').replace(/\.test(\.ts)?$/, ''))
    const path = name.path.replace(/Test$/, '') || name.path
    const unit = this.option('unit') === true
    this.writeFromStub(
      unit ? 'test.unit' : 'test.feature',
      `tests/${unit ? 'Unit' : 'Feature'}/${path}.test.ts`,
      { title: name.className.replace(/Test$/, '') || name.className },
      { type: 'Test', force: this.option('force') === true },
    )
    this.report()
  }
}

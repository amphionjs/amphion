import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:rule Uppercase` writes a validation rule class to app/Rules, like Laravel's. */
export default class MakeRuleCommand extends GeneratorCommand {
  static signature = `make:rule
    {name : The name of the rule}
    {--force : Overwrite the rule if it already exists}`
  static description = 'Create a new validation rule'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    this.writeFromStub(
      'rule',
      `app/Rules/${name.path}.ts`,
      { className: name.className },
      { type: 'Rule', force: this.option('force') === true },
    )
    this.report()
  }
}

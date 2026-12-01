import { Str } from '@amphion/core'
import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:command SendEmails` writes app/Console/Commands/SendEmails.ts. */
export default class MakeCommandCommand extends GeneratorCommand {
  static signature = `make:command
    {name : The name of the command class}
    {--command= : The command name used on the command line (default: app:send-emails)}
    {--force : Overwrite the command if it already exists}`
  static description = 'Create a new lyre command'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    const base = name.className.replace(/Command$/, '') || name.className
    const command = this.option<string | null>('command') ?? `app:${Str.kebab(base)}`
    this.writeFromStub(
      'command',
      `app/Console/Commands/${name.path}.ts`,
      { className: name.className, command },
      { type: 'Command', force: this.option('force') === true },
    )
    this.report()
  }
}

import { Command } from '../command.ts'
import { argumentNote, describeCommand, optionLabel, optionNote, usage } from '../describe.ts'
import { allOptions } from '../parse.ts'

/** Shows a command's description, usage, arguments and options. */
export default class HelpCommand extends Command {
  static signature = `help
    {command_name=help : The command to describe}`
  static description = 'Display help for a command'

  async handle(): Promise<void> {
    const command = await this.kernel.find(this.argument('command_name'))
    const definition = this.kernel.definition(command)
    if (this.wantsJson()) {
      this.json(describeCommand(command, definition))
      return
    }

    const options = allOptions(definition)
    const rows: [string, string][] = [
      ...definition.arguments.map(
        (arg) => [arg.name, arg.description + argumentNote(arg)] as [string, string],
      ),
      ...options.map(
        (option) =>
          [optionLabel(option), option.description + optionNote(option)] as [string, string],
      ),
    ]
    const width = Math.max(0, ...rows.map(([label]) => label.length)) + 2

    if (command.description) {
      this.line('Description:', 'yellow')
      this.line(`  ${command.description}`)
      this.newLine()
    }
    this.line('Usage:', 'yellow')
    this.line(`  node lyre.ts ${usage(definition)}`)
    if (definition.arguments.length > 0) {
      this.newLine()
      this.line('Arguments:', 'yellow')
      for (const arg of definition.arguments) {
        this.line(
          `  ${this.output.style('green', arg.name.padEnd(width))}${arg.description}${argumentNote(arg)}`,
        )
      }
    }
    this.newLine()
    this.line('Options:', 'yellow')
    for (const option of options) {
      this.line(
        `  ${this.output.style('green', optionLabel(option).padEnd(width))}${option.description}${optionNote(option)}`,
      )
    }
    if (command.help) {
      this.newLine()
      this.line('Help:', 'yellow')
      for (const line of command.help.trim().split('\n')) this.line(`  ${line}`)
    }
  }
}

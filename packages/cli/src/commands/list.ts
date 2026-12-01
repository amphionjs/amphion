import { Command } from '../command.ts'
import { describeCommand, optionLabel } from '../describe.ts'
import { GLOBAL_OPTIONS } from '../parse.ts'
import { frameworkVersion } from '../support.ts'

/** Lists the commands, grouped by namespace. `--json` gives each command's full definition. */
export default class ListCommand extends Command {
  static signature = `list
    {namespace? : Only list the commands in this namespace, such as make}`
  static description = 'List the commands'

  async handle(): Promise<void> {
    const namespace = this.argument<string | null>('namespace')
    const all = await this.kernel.commands()
    const commands = [...all.entries()]
      .filter(([, command]) => !command.hidden || this.output.verbose)
      .filter(([name]) => namespace === null || name.startsWith(`${namespace}:`))
      .sort(([a], [b]) => Number(a.includes(':')) - Number(b.includes(':')) || a.localeCompare(b))

    if (this.wantsJson()) {
      this.json({
        name: 'Amphion',
        version: frameworkVersion(),
        commands: commands.map(([, command]) =>
          describeCommand(command, this.kernel.definition(command)),
        ),
      })
      return
    }

    this.line(`Amphion Framework ${this.output.style('green', frameworkVersion())}`)
    this.newLine()
    this.line('Usage:', 'yellow')
    this.line('  node lyre.ts <command> [options] [arguments]')
    this.newLine()
    this.line('Options:', 'yellow')
    const labels = [
      ...GLOBAL_OPTIONS.map((option) => [optionLabel(option), option.description] as const),
      ['-V, --version', 'Display the Amphion version'] as const,
    ]
    const labelWidth = Math.max(...labels.map(([label]) => label.length)) + 2
    for (const [label, description] of labels) {
      this.line(`  ${this.output.style('green', label.padEnd(labelWidth))}${description}`)
    }
    this.newLine()
    this.line(
      namespace === null
        ? 'Available commands:'
        : `Available commands for the "${namespace}" namespace:`,
      'yellow',
    )

    const width = Math.max(0, ...commands.map(([name]) => name.length)) + 2
    let group: string | undefined
    for (const [name, command] of commands) {
      const ns = name.includes(':') ? name.slice(0, name.indexOf(':')) : ''
      if (ns !== group && ns !== '' && namespace === null) this.line(` ${ns}`, 'yellow')
      group = ns
      this.line(`  ${this.output.style('green', name.padEnd(width))}${command.description ?? ''}`)
    }
  }
}

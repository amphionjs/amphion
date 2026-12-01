import { ConfigRepository } from '@amphion/core'
import { Command } from '../../../../../../src/index.ts'

export default class GreetCommand extends Command {
  static signature = 'app:greet {name} {--shout : Use capitals}'
  static description = 'Greet someone'
  static methods: { handle: readonly [typeof ConfigRepository] } = { handle: [ConfigRepository] }

  handle(config: ConfigRepository): void {
    const text = `Hello, ${this.argument('name')}, from ${config.get('app.name' as never)}!`
    this.info(this.option('shout') ? text.toUpperCase() : text)
  }
}

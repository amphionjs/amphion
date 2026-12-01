import { Command } from '../../../../../../../src/index.ts'

export default class SecretCommand extends Command {
  static signature = 'app:secret'
  static description = 'Hidden from list'
  static hidden = true

  handle() {
    return 3
  }
}

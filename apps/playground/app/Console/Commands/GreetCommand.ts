import { Command } from '@amphion/cli'
import Greeter from '#app/Services/Greeter.ts'

/** An example command: `pnpm lyre app:greet Ann --shout`. */
export default class GreetCommand extends Command {
  static signature = `app:greet
    {name : Who to greet}
    {--shout : Print the greeting in capitals}`
  static description = 'Greet someone with the Greeter service'
  static methods = { handle: [Greeter] } as const

  handle(greeter: Greeter) {
    const greeting = greeter.greetPerson(this.argument('name'))
    this.info(this.option('shout') ? greeting.toUpperCase() : greeting)
  }
}

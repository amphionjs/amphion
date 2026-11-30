import type { HttpContext } from '@amphion/http'
import Greeter from '#app/Services/Greeter.ts'

/** Shows a controller with constructor injection, resolved for each request. */
export default class GreetingController {
  static inject = [Greeter] as const

  greeter: Greeter

  constructor(greeter: Greeter) {
    this.greeter = greeter
  }

  show({ params }: HttpContext) {
    return { message: this.greeter.greetPerson(params.name) }
  }
}

import { ServiceProvider } from '@amphion/core'
import Greeter from '#app/Services/Greeter.ts'

export default class AppServiceProvider extends ServiceProvider {
  register(): void {
    this.app.singleton(Greeter)
  }

  shutdown(): void {
    // stderr, so it never mixes into the JSON that `node lyre.ts <command> --json` prints.
    console.error('AppServiceProvider: shut down.')
  }
}

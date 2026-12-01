import { ServiceProvider } from '@amphion/core'
import Greeter from '#app/Services/Greeter.ts'
import PostRepository from '#app/Services/PostRepository.ts'

export default class AppServiceProvider extends ServiceProvider {
  register(): void {
    this.app.singleton(Greeter)
    this.app.singleton(PostRepository)
  }

  shutdown(): void {
    // stderr, so it never mixes into the JSON that `node lyre.ts <command> --json` prints.
    console.error('AppServiceProvider: shut down.')
  }
}

import { ServiceProvider } from '@amphion/core'
import Greeter from '#app/Services/Greeter.ts'
import PostRepository from '#app/Services/PostRepository.ts'

export default class AppServiceProvider extends ServiceProvider {
  register(): void {
    this.app.singleton(Greeter)
    this.app.singleton(PostRepository)
  }

  shutdown(): void {
    console.log('AppServiceProvider: shut down.')
  }
}

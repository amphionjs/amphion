import { type ConfigPath, ServiceProvider } from '@amphion/core'
import type { ServicesConfig } from './config.ts'
import { SocialiteManager } from './manager.ts'

/** Registers the {@link SocialiteManager} behind the `Socialite` facade, from `config/services.ts`. */
export class SocialiteServiceProvider extends ServiceProvider {
  register(): void {
    const app = this.app
    app.singleton(
      SocialiteManager,
      () => new SocialiteManager(app.config.get('services' as ConfigPath) as ServicesConfig),
    )
  }
}

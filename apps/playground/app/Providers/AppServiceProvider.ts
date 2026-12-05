import { ServiceProvider } from '@amphion/core'
import { Limit, RateLimiter } from '@amphion/http'
import Greeter from '#app/Services/Greeter.ts'

export default class AppServiceProvider extends ServiceProvider {
  register(): void {
    this.app.singleton(Greeter)
  }

  boot(): void {
    // Logins: 5 tries a minute per email and IP (Laravel Breeze's LoginRequest).
    RateLimiter.for('login', (ctx) =>
      Limit.perMinute(5).by(
        `${String(ctx.request.input('email', '')).toLowerCase()}|${ctx.request.ip()}`,
      ),
    )
    // Two-factor codes: 5 tries a minute per login waiting for its code (Fortify's limiter).
    RateLimiter.for('two-factor', (ctx) =>
      Limit.perMinute(5).by(
        String(ctx.session.get<{ id?: unknown }>('login', {}).id ?? ctx.request.ip()),
      ),
    )
    // POST /api/tokens: 5 tries a minute per email and IP, so passwords cannot be guessed fast.
    RateLimiter.for('api-tokens', (ctx) =>
      Limit.perMinute(5).by(
        `${String(ctx.request.input('email', '')).toLowerCase()}|${ctx.request.ip()}`,
      ),
    )
  }

  shutdown(): void {
    // stderr, so it never mixes into the JSON that `node lyre.ts <command> --json` prints.
    console.error('AppServiceProvider: shut down.')
  }
}

import type { CommandEntry } from '@amphion/cli'
import { ServiceProvider } from '@amphion/core'
import { httpSetup } from '@amphion/http'
import { AccessGate } from './gate.ts'
import { Authorize } from './middleware.ts'

/**
 * Registers authorization: the gate behind the `Gate` facade, `ctx.authorize()`, the `can`
 * middleware and `route.can()`, and the `make:policy` command. Define gates and policies in a
 * service provider's `boot()`.
 */
export class AuthorizationServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [() => import('./commands/make-policy.ts')]

  register(): void {
    const app = this.app
    app.singleton(AccessGate, () => new AccessGate(app))
    httpSetup(app).middleware.alias({ can: Authorize })
  }
}

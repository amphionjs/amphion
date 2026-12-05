import type { CommandEntry } from '@amphion/cli'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import { httpSetup } from '@amphion/http'
import type { SessionConfig } from './config.ts'
import { SessionManager } from './manager.ts'
import { StartSession } from './middleware/start-session.ts'
import { ValidateCsrfToken } from './middleware/validate-csrf-token.ts'

/**
 * Registers sessions: the {@link SessionManager} from `config/session.ts`, and `StartSession`
 * and `ValidateCsrfToken` at the start of the `web` middleware group, as in Laravel. CSRF
 * protection is on for every web route; skip paths with `middleware.validateCsrfTokens()`, or
 * remove it with `middleware.web({ remove: [ValidateCsrfToken] })`.
 */
export class SessionServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [() => import('./commands/make-session-table.ts')]

  register(): void {
    const app = this.app
    app.singleton(
      SessionManager,
      () => new SessionManager(app, app.config.get('session' as ConfigPath) as SessionConfig),
    )
    httpSetup(app).middleware.web({ prepend: [StartSession, ValidateCsrfToken] })
  }
}

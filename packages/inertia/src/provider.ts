import type { CommandEntry } from '@amphion/cli'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import { HttpContext } from '@amphion/http'
import type { InertiaConfig } from './config.ts'
import { InertiaManager, InertiaRequest } from './inertia.ts'

declare module '@amphion/http' {
  interface HttpContext {
    /** This request's Inertia state: shared props, version, history (`ctx.inertia.render()`). */
    readonly inertia: InertiaRequest
  }
}

/**
 * Registers Inertia: `ctx.inertia`, the root view, server-side rendering, and the
 * `inertia:start-ssr` and `make:inertia-middleware` commands. Add `HandleInertiaRequests` (your
 * subclass) to the `web` middleware group.
 */
export class InertiaServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [
    () => import('./commands/start-ssr.ts'),
    () => import('./commands/make-inertia-middleware.ts'),
  ]

  register(): void {
    const app = this.app
    app.singleton(
      InertiaManager,
      () =>
        new InertiaManager(app, (app.config.get('inertia' as ConfigPath) ?? {}) as InertiaConfig),
    )
    if (!('inertia' in HttpContext.prototype)) {
      HttpContext.getter(
        'inertia',
        (ctx) => new InertiaRequest(ctx, ctx.container.make(InertiaManager)),
        { singleton: true },
      )
    }
  }
}

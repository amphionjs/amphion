import { config } from '@amphion/core'
import type { HttpContext } from '@amphion/http'
import { HandleInertiaRequests as Middleware } from '@amphion/inertia'

/** Inertia's middleware: the root view and the props every page gets. */
export default class HandleInertiaRequests extends Middleware {
  /** The root view, resources/views/app.ts. */
  override rootView = 'app'

  /** The props every page gets. Keep super.share(), which shares the validation errors. */
  override async share(ctx: HttpContext): Promise<Record<string, unknown>> {
    return {
      ...(await super.share(ctx)),
      appName: config('app.name'),
    }
  }
}

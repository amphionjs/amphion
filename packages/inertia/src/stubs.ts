/** The stubs of this package's generators (packages ship only `dist`, so stubs are strings). */
export const INERTIA_STUBS: Readonly<Record<string, string>> = {
  'inertia-middleware': `import type { HttpContext } from '@amphion/http'
import { HandleInertiaRequests as Middleware } from '@amphion/inertia'

export default class {{ className }} extends Middleware {
  /** The root view, under resources/views/. */
  override rootView = 'app'

  /** The props every page gets. Keep super.share(), which shares the validation errors. */
  override async share(ctx: HttpContext): Promise<Record<string, unknown>> {
    return {
      ...(await super.share(ctx)),
    }
  }
}
`,
}

import type { InertiaResponse } from './inertia.ts'
import type { PageProps } from './props.ts'

type Instance<C> = C extends abstract new (...args: never[]) => infer I ? I : C

type ActionResult<C, M extends PropertyKey> =
  Instance<C> extends infer I
    ? M extends keyof I
      ? I[M] extends (...args: never[]) => infer R
        ? Awaited<R>
        : never
      : never
    : never

/**
 * The props a page component receives from a controller action, so they are written once, in
 * the controller, and checked by `tsc` in the page:
 *
 * ```tsx
 * // resources/js/pages/Users/Index.tsx
 * import type { InferPageProps } from '@amphion/inertia'
 * import type UsersController from '#app/Http/Controllers/UsersController.ts'
 *
 * export default function Index({ users }: InferPageProps<typeof UsersController, 'index'>) {}
 * ```
 *
 * Functions are resolved, and `optional()` and `defer()` props are optional. An action that may
 * also redirect is fine: only its `inertia()` result counts. The import is type-only, so the
 * page never bundles server code.
 */
export type InferPageProps<C, M extends PropertyKey = 'handle'> = PageProps<
  Extract<ActionResult<C, M>, InertiaResponse<Record<string, unknown>>> extends InertiaResponse<
    infer P
  >
    ? P
    : never
>

/** The props of an `inertia()` result, for a route closure: `PropsOf<typeof page>`. */
export type PropsOf<R> = PageProps<Awaited<R> extends InertiaResponse<infer P> ? P : never>

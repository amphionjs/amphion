/**
 * @amphion/inertia: the Inertia.js v3 server adapter, for React pages. `inertia()` pages with
 * typed props (`InferPageProps`), partial reloads, `optional()`, `defer()`, `merge()`, `once()`
 * and `always()` props, the `HandleInertiaRequests` middleware, and server-side rendering in
 * the app's own process.
 */
export type { InertiaConfig, PageObject, SsrResult } from './config.ts'
export { Inertia, inertia } from './helpers.ts'
export {
  InertiaManager,
  InertiaRequest,
  InertiaResponse,
  location,
  pageBody,
  type RootView,
  type RootViewData,
  RootViewException,
} from './inertia.ts'
export { HandleInertiaRequests, validationErrors } from './middleware.ts'
export {
  always,
  deepMerge,
  defer,
  InertiaProp,
  isInertiaProp,
  type Lazy,
  type MergeStrategy,
  merge,
  type OnceOptions,
  once,
  optional,
  type PageProps,
  type ResolvedProp,
} from './props.ts'
export { InertiaServiceProvider } from './provider.ts'
export { HttpSsr, InProcessSsr, SsrException, type SsrRenderer } from './ssr.ts'
export type { InferPageProps, PropsOf } from './types.ts'

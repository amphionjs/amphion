import { NoRequestScopeException, RequestContext } from '@amphion/core'
import { HttpContext, type Responsable } from '@amphion/http'
import { type InertiaRequest, InertiaResponse, location } from './inertia.ts'
import { always, deepMerge, defer, merge, once, optional } from './props.ts'

/**
 * A page response: `return inertia('Users/Index', { users })`. Laravel's `inertia()` helper and
 * `Inertia::render()`.
 */
export function inertia<P extends Record<string, unknown> = Record<string, never>>(
  component: string,
  props: P = {} as P,
): InertiaResponse<P> {
  return new InertiaResponse(component, props)
}

function current(): InertiaRequest {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as
    | (HttpContext & { inertia: InertiaRequest })
    | undefined
  if (ctx === undefined) {
    throw new NoRequestScopeException('Inertia is only available while a request is handled.', {
      help: 'Call Inertia.share() and the history helpers from a route, a controller or middleware.',
    })
  }
  return ctx.inertia
}

/** Laravel's `Inertia` facade. Sharing and history apply to the current request. */
export const Inertia: {
  render: typeof inertia
  share(key: string | Record<string, unknown>, value?: unknown): InertiaRequest
  getShared(key?: string): unknown
  location(url: string): Responsable
  encryptHistory(encrypt?: boolean): InertiaRequest
  clearHistory(): InertiaRequest
  optional: typeof optional
  defer: typeof defer
  always: typeof always
  merge: typeof merge
  deepMerge: typeof deepMerge
  once: typeof once
} = {
  render: inertia,
  share: (key, value) => current().share(key, value),
  getShared: (key) => (key === undefined ? current().getShared() : current().getShared(key)),
  location,
  encryptHistory: (encrypt) => current().encryptHistory(encrypt),
  clearHistory: () => current().clearHistory(),
  optional,
  defer,
  always,
  merge,
  deepMerge,
  once,
}

import { RequestContext, type Token } from '@amphion/core'
import type { Router } from './router.ts'

// Well-known keys (`Symbol.for`) that let packages in higher layers reach the HTTP layer
// without importing it, so they work whether or not an app installs @amphion/http.

/** The current `Request`, in the request scope's free storage (`RequestContext.get().data`). */
export const REQUEST_KEY: unique symbol = Symbol.for('amphion.http.request') as never

/**
 * The previous URL of this browser session, in the request scope's free storage: a function
 * returning it, or `undefined`. `@amphion/session` sets it, so `redirect().back()` and
 * `url().previous()` work without a `Referer` header.
 */
export const PREVIOUS_URL_KEY: unique symbol = Symbol.for('amphion.http.previousUrl') as never

/** The previous URL that `@amphion/session` recorded for the current request, if any. */
export function sessionPreviousUrl(): string | undefined {
  const read = RequestContext.get()?.data.get(PREVIOUS_URL_KEY) as (() => unknown) | undefined
  const url = read?.()
  return typeof url === 'string' ? url : undefined
}

/** The app's `Router`, as a container alias. The ORM registers implicit route model binding through it. */
export const ROUTER_KEY: Token<Router> = Symbol.for('amphion.http.router') as Token<Router>

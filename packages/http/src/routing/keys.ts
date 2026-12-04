import type { Token } from '@amphion/core'
import type { Router } from './router.ts'

// Well-known keys (`Symbol.for`) that let packages in higher layers reach the HTTP layer
// without importing it, so they work whether or not an app installs @amphion/http.

/** The current `Request`, in the request scope's free storage (`RequestContext.get().data`). */
export const REQUEST_KEY: unique symbol = Symbol.for('amphion.http.request') as never

/** The app's `Router`, as a container alias. The ORM registers implicit route model binding through it. */
export const ROUTER_KEY: Token<Router> = Symbol.for('amphion.http.router') as Token<Router>

import { RequestContext, type Token } from '@amphion/core'
import type { HttpContext } from '../context.ts'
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

/** What the HTTP layer needs from a session: `redirect().guest()` and `intended()` use it. */
export interface SessionAccess {
  put(key: string, value: unknown): unknown
  pull<T = unknown>(key: string, fallback?: T): T
}

/**
 * The current request's session, in the request scope's free storage. `@amphion/session` sets
 * it, so `@amphion/http` does not import the session package.
 */
export const SESSION_KEY: unique symbol = Symbol.for('amphion.http.session') as never

/** The current request's session, when it has one. */
export function currentSession(): SessionAccess | undefined {
  return RequestContext.get()?.data.get(SESSION_KEY) as SessionAccess | undefined
}

/** The previous URL that `@amphion/session` recorded for the current request, if any. */
export function sessionPreviousUrl(): string | undefined {
  const read = RequestContext.get()?.data.get(PREVIOUS_URL_KEY) as (() => unknown) | undefined
  const url = read?.()
  return typeof url === 'string' ? url : undefined
}

/** Finds the id of the request's user, or `undefined` for a guest. */
export type UserResolver = (ctx: HttpContext) => Promise<unknown>

/**
 * The container key of the app's {@link UserResolver}. `@amphion/auth` binds it, so
 * `throttle:60,1` counts per user (resolved on demand, like Laravel's `$request->user()`)
 * without importing the auth package.
 */
export const USER_RESOLVER_KEY: Token<UserResolver> = Symbol.for(
  'amphion.http.userResolver',
) as Token<UserResolver>

/** The app's `Router`, as a container alias. The ORM registers implicit route model binding through it. */
export const ROUTER_KEY: Token<Router> = Symbol.for('amphion.http.router') as Token<Router>

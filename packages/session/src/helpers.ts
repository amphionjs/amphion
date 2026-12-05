import { RequestContext } from '@amphion/core'
import { HttpContext } from '@amphion/http'
import { SessionNotStartedException } from './errors.ts'
import type { SessionData } from './handlers/handler.ts'
import { sessionOf } from './request-session.ts'
import type { Session } from './session.ts'

function current(): Session {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
  const session = ctx === undefined ? undefined : sessionOf(ctx)
  if (session === undefined) {
    throw new SessionNotStartedException('There is no session in the current request.')
  }
  return session
}

/**
 * The current request's session, like Laravel's `session()` helper:
 *
 * ```ts
 * session()                    // the Session
 * session('locale', 'en')      // a value, with a fallback
 * session({ locale: 'fr' })    // stores values
 * ```
 */
export function session(): Session
export function session<T = unknown>(key: string, fallback?: T): T
export function session(values: SessionData): void
export function session(key?: string | SessionData, fallback?: unknown): unknown {
  const store = current()
  if (key === undefined) return store
  if (typeof key === 'string') return store.get(key, fallback)
  store.put(key)
  return undefined
}

/** The current session's CSRF token, like Laravel's `csrf_token()`. */
export function csrfToken(): string {
  return current().token()
}

/**
 * A hidden form field with the CSRF token, like Laravel's `csrf_field()` and `@csrf`:
 *
 * ```ts
 * html`<form method="POST" action="/profile">${raw(csrfField())} ...</form>`
 * ```
 */
export function csrfField(): string {
  const token = csrfToken().replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
  return `<input type="hidden" name="_token" value="${token}" autocomplete="off">`
}

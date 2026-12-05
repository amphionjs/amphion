import { ExceptionHandler, Exceptions, HttpContext, Request, Response } from '@amphion/http'
import { ValidationException } from '@amphion/validator'
import { SessionNotStartedException } from './errors.ts'
import type { SessionData } from './handlers/handler.ts'
import { MessageBag } from './message-bag.ts'
import { contextOf, sessionOf } from './request-session.ts'
import type { Session } from './session.ts'

// Adds the session to the HTTP layer: ctx.session, request.session() and old(), the redirect
// helpers with() / withErrors() / withInput(), and the redirect back after a failed validation.
// Each addition is defined once, as in @amphion/validator's request macro.

/** Input fields never flashed back to the form, like Laravel's `$dontFlash`. */
const DEFAULT_DONT_FLASH = ['password', 'password_confirmation', 'current_password']
/** Framework fields that are not the user's input. */
const NEVER_FLASHED = ['_token', '_method']

const dontFlash = new WeakMap<ExceptionHandler, Set<string>>()

/** Error messages as `withErrors()` accepts them. */
export type ErrorsInput = MessageBag | Record<string, string | readonly string[]> | string

declare module '@amphion/http' {
  interface HttpContext {
    /** The request's session (routes in the `web` group). `E_SESSION_NOT_STARTED` elsewhere. */
    readonly session: Session
  }

  interface Request {
    /** The request's session, like Laravel's `$request->session()`. */
    session(): Session
    /** True when the route runs with a session. */
    hasSession(): boolean
    /**
     * Input flashed by the previous request, such as a form that failed validation, like
     * Laravel's `old()`: `request.old('email')`.
     */
    old(key?: string, fallback?: unknown): unknown
    /** Flashes the input for the next request (without files and passwords). */
    flash(): void
    /** Flashes only some input fields. */
    flashOnly(...keys: (string | readonly string[])[]): void
    /** Flashes the input except some fields. */
    flashExcept(...keys: (string | readonly string[])[]): void
  }

  interface Response {
    /**
     * Flashes data for the next request, usually with a redirect:
     * `return response.redirect().route('home').with('status', 'Saved!')`.
     */
    with(key: string | Record<string, unknown>, value?: unknown): this
    /** Flashes error messages for the next request, in a bag (default `default`). */
    withErrors(errors: ErrorsInput, bag?: string): this
    /** Flashes the input (or the given values) for `old()` on the next request. */
    withInput(input?: Record<string, unknown>): this
    /** Flashes only some input fields. */
    onlyInput(...keys: string[]): this
    /** Flashes the input except some fields. */
    exceptInput(...keys: string[]): this
  }

  interface Exceptions {
    /**
     * Input fields never flashed back after a failed validation, like Laravel 11's
     * `dontFlash()`. `password`, `password_confirmation` and `current_password` always are.
     */
    dontFlash(...fields: string[]): this
  }
}

/** The session of the current request, or `E_SESSION_NOT_STARTED`. */
export function requireSession(ctx: HttpContext): Session {
  const session = sessionOf(ctx)
  if (session === undefined) {
    throw new SessionNotStartedException('This request has no session.')
  }
  return session
}

function define(target: object, name: string, value: (...args: never[]) => unknown): void {
  if (Object.hasOwn(target, name)) return
  Object.defineProperty(target, name, {
    configurable: true,
    writable: true,
    enumerable: false,
    value,
  })
}

/** The request's input, ready to flash: no files, no framework fields, no passwords. */
function flashable(request: Request, extra: readonly string[] = []): SessionData {
  const input = { ...request.input() }
  for (const key of [...DEFAULT_DONT_FLASH, ...NEVER_FLASHED, ...extra]) delete input[key]
  return input
}

/** The context of a request or response that runs with a session, or `E_SESSION_NOT_STARTED`. */
function requireContext(owner: Request | Response): HttpContext {
  const ctx = contextOf(owner)
  if (ctx === undefined) throw new SessionNotStartedException('This request has no session.')
  return ctx
}

function bagFrom(errors: ErrorsInput): Record<string, string[]> {
  if (errors instanceof MessageBag) return errors.messages()
  if (typeof errors === 'string') return { error: [errors] }
  return Object.fromEntries(
    Object.entries(errors).map(([field, messages]) => [
      field,
      typeof messages === 'string' ? [messages] : [...messages],
    ]),
  )
}

if (!Object.hasOwn(HttpContext.prototype, 'session')) {
  HttpContext.getter('session', (ctx) => requireSession(ctx))
}

define(Request.prototype, 'session', function (this: Request) {
  return requireSession(requireContext(this))
})
define(Request.prototype, 'hasSession', function (this: Request) {
  const ctx = contextOf(this)
  return ctx !== undefined && sessionOf(ctx) !== undefined
})
define(Request.prototype, 'old', function (this: Request, key?: string, fallback?: unknown) {
  const ctx = contextOf(this)
  const session = ctx === undefined ? undefined : sessionOf(ctx)
  if (session === undefined) return key === undefined ? {} : fallback
  return session.getOldInput(key, fallback)
})
define(Request.prototype, 'flash', function (this: Request) {
  requireSession(requireContext(this)).flashInput(flashable(this))
})
define(
  Request.prototype,
  'flashOnly',
  function (this: Request, ...keys: (string | readonly string[])[]) {
    const input = flashable(this)
    const only: SessionData = {}
    for (const key of keys.flat()) if (Object.hasOwn(input, key)) only[key] = input[key]
    requireSession(requireContext(this)).flashInput(only)
  },
)
define(
  Request.prototype,
  'flashExcept',
  function (this: Request, ...keys: (string | readonly string[])[]) {
    requireSession(requireContext(this)).flashInput(flashable(this, keys.flat()))
  },
)

define(
  Response.prototype,
  'with',
  function (this: Response, key: string | Record<string, unknown>, value?: unknown) {
    const session = requireSession(requireContext(this))
    const values = typeof key === 'string' ? { [key]: value } : key
    for (const [name, item] of Object.entries(values)) session.flash(name, item)
    return this
  },
)
define(
  Response.prototype,
  'withErrors',
  function (this: Response, errors: ErrorsInput, bag = 'default') {
    const session = requireSession(requireContext(this))
    const bags = session.get<Record<string, Record<string, string[]>>>('errors', {})
    session.flash('errors', { ...bags, [bag]: bagFrom(errors) })
    return this
  },
)
define(Response.prototype, 'withInput', function (this: Response, input?: Record<string, unknown>) {
  const ctx = requireContext(this)
  requireSession(ctx).flashInput(input ?? flashable(ctx.request))
  return this
})
define(Response.prototype, 'onlyInput', function (this: Response, ...keys: string[]) {
  const ctx = requireContext(this)
  const input = flashable(ctx.request)
  const only: SessionData = {}
  for (const key of keys) if (Object.hasOwn(input, key)) only[key] = input[key]
  requireSession(ctx).flashInput(only)
  return this
})
define(Response.prototype, 'exceptInput', function (this: Response, ...keys: string[]) {
  const ctx = requireContext(this)
  requireSession(ctx).flashInput(flashable(ctx.request, keys))
  return this
})

define(Exceptions.prototype, 'dontFlash', function (this: Exceptions, ...fields: string[]) {
  const set = dontFlash.get(this.handler) ?? new Set<string>()
  for (const field of fields) set.add(field)
  dontFlash.set(this.handler, set)
  return this
})

// A failed validation on a page with a session goes back to the form, with the errors and the
// input (Laravel's exception handler does the same in `invalid()`).
ValidationException.browserRenderer ??= (error, ctx) => {
  const session = sessionOf(ctx)
  if (session === undefined) return false
  const handler = ctx.container.bound(ExceptionHandler)
    ? ctx.container.make(ExceptionHandler)
    : undefined
  const extra = handler === undefined ? [] : [...(dontFlash.get(handler) ?? [])]
  session.flashInput(flashable(ctx.request, extra))
  const bags = session.get<Record<string, Record<string, string[]>>>('errors', {})
  session.flash('errors', { ...bags, [error.errorBag]: error.errors })
  const redirect = ctx.response.redirect()
  if (error.redirectTo === undefined) redirect.back()
  else redirect.to(error.redirectTo)
  return true
}

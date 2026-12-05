import type { HttpContext, Request, Response } from '@amphion/http'
import type { Session } from './session.ts'

// The session of each request, and the context each request and response belong to. Kept in
// weak maps, so nothing outlives the request.

const sessions = new WeakMap<HttpContext, Session>()
const owners = new WeakMap<Request | Response, HttpContext>()

/** Attaches a started session to a request. `StartSession` calls it. */
export function attachSession(ctx: HttpContext, session: Session): void {
  sessions.set(ctx, session)
  owners.set(ctx.request, ctx)
  owners.set(ctx.response, ctx)
}

/** The session of a request, or `undefined` when the route runs without one. */
export function sessionOf(ctx: HttpContext): Session | undefined {
  return sessions.get(ctx)
}

/** The context of a request or response that runs with a session. */
export function contextOf(owner: Request | Response): HttpContext | undefined {
  return owners.get(owner)
}

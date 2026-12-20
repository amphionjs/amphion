import type { HttpContext } from '../context.ts'
import { Response } from './response.ts'

/**
 * An object that writes its own response, like Laravel's `Responsable`: a route that returns one
 * gets `toResponse(ctx)` called. `@amphion/inertia`'s `inertia()` returns one, so the page is
 * built with the request in hand. `toResponse` may also return a value to send.
 */
export interface Responsable {
  toResponse(ctx: HttpContext): unknown
}

/** True for an object with a `toResponse()` method. */
export function isResponsable(value: unknown): value is Responsable {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { toResponse?: unknown }).toResponse === 'function'
  )
}

/**
 * Sends what a route or an error renderer returned: a `Responsable` writes itself, `undefined`,
 * `null` or the response itself leave the response as it is, and anything else is `send()`.
 */
export async function respondWith(ctx: HttpContext, result: unknown): Promise<void> {
  let value = result
  for (let depth = 0; depth < 8 && isResponsable(value); depth++) {
    value = await value.toResponse(ctx)
  }
  if (value === undefined || value === null || value instanceof Response) return
  ctx.response.send(value)
}

import { type Container, DeferredBindingException } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import {
  isMiddlewareClass,
  type MiddlewareClass,
  type MiddlewareHandler,
  type NextFn,
  type ResolvedMiddleware,
} from './middleware.ts'

/** Renders an error into the response, so outer middleware still see a response. */
export type ErrorRenderer = (ctx: HttpContext, error: unknown) => Promise<void>

const terminables = new WeakMap<HttpContext, MiddlewareHandler[]>()

/** The middleware instances of a request that have a `terminate()` method, in run order. */
export function terminableMiddleware(ctx: HttpContext): readonly MiddlewareHandler[] {
  return terminables.get(ctx) ?? []
}

/**
 * Runs middleware as an onion around `destination`: each one does its work, awaits `next()`, and
 * can then change the response.
 *
 * An error in an inner layer is rendered into the response right there (as in Laravel's routing
 * pipeline), so `await next()` does not throw and every outer middleware still runs its "after"
 * part, for example to add headers to an error page.
 */
export async function runPipeline(
  ctx: HttpContext,
  stack: readonly ResolvedMiddleware[],
  destination: () => Promise<void>,
  container: Container,
  renderError: ErrorRenderer,
): Promise<void> {
  const run = async (index: number): Promise<void> => {
    if (index === stack.length) return destination()
    const { handler, params } = stack[index] as ResolvedMiddleware
    let called = false
    const next: NextFn = async () => {
      if (called) throw new Error(`next() was called twice by middleware number ${index + 1}.`)
      called = true
      try {
        await run(index + 1)
      } catch (error) {
        await renderError(ctx, error)
      }
    }
    if (isMiddlewareClass(handler)) {
      const instance = resolveMiddleware(container, handler) ?? (await container.makeAsync(handler))
      if (typeof instance.terminate === 'function') {
        const list = terminables.get(ctx)
        if (list) list.push(instance)
        else terminables.set(ctx, [instance])
      }
      await instance.handle(ctx, next, ...params)
    } else {
      await handler(ctx, next)
    }
  }

  try {
    await run(0)
  } catch (error) {
    await renderError(ctx, error)
  }
}

/**
 * Resolves a middleware class synchronously, which is the common case (a cached singleton or a
 * plain class). Returns `undefined` when a deferred provider must load first.
 */
function resolveMiddleware(
  container: Container,
  handler: MiddlewareClass,
): MiddlewareHandler | undefined {
  try {
    return container.make(handler)
  } catch (error) {
    if (error instanceof DeferredBindingException) return undefined
    throw error
  }
}

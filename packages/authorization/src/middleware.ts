import type { HttpContext, NextFn } from '@amphion/http'
import { Router } from '@amphion/http'
import { AccessGate } from './gate.ts'

/**
 * Checks an ability before the route runs, like Laravel's `Authorize` middleware. Use it by
 * its alias, naming the ability and the route parameters to pass (bound to models with
 * `Route.model()` or implicit binding): `.middleware('can:update,post')`. A name that is not a
 * route parameter is passed as it is. Or use `route.can('update', 'post')`, which also takes a
 * model class: `route.can('create', Post)`.
 */
export class Authorize {
  async handle(ctx: HttpContext, next: NextFn, ability = '', ...models: string[]): Promise<void> {
    await authorizeRoute(ctx, ability, models)
    await next()
  }
}

/** Binds the route's models, then authorizes the ability with them. */
export async function authorizeRoute(
  ctx: HttpContext,
  ability: string,
  models: readonly unknown[],
): Promise<void> {
  if (models.some((model) => typeof model === 'string' && model in ctx.params)) {
    await ctx.container.make(Router).substituteBindings(ctx)
  }
  const args = models.map((model) =>
    typeof model === 'string' && model in ctx.params ? ctx.params[model] : model,
  )
  await ctx.container.make(AccessGate).authorize(ability, ...args)
}

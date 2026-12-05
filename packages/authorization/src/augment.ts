import { HttpContext, type MiddlewareFunction, RouteDefinition } from '@amphion/http'
import type { AnyClass } from './gate.ts'
import { AccessGate } from './gate.ts'
import { authorizeRoute } from './middleware.ts'
import type { AuthResponse } from './response.ts'

// Adds ctx.authorize() and route.can(), each defined once.

declare module '@amphion/http' {
  interface HttpContext {
    /**
     * Throws unless the request's user may (`E_UNAUTHORIZED_ACTION`, 403), like a Laravel
     * controller's `$this->authorize()`: `await ctx.authorize('update', post)`.
     */
    readonly authorize: (ability: string, ...args: unknown[]) => Promise<AuthResponse>
  }

  interface RouteDefinition {
    /**
     * Authorizes the route before it runs, like Laravel's `->can()`: `.can('update', 'post')`
     * passes the bound `{post}`; `.can('create', Post)` passes the model class.
     */
    can(ability: string, ...models: (string | AnyClass)[]): this
  }
}

if (!Object.hasOwn(HttpContext.prototype, 'authorize')) {
  HttpContext.getter(
    'authorize',
    (ctx) =>
      (ability: string, ...args: unknown[]) =>
        ctx.container.make(AccessGate).authorize(ability, ...args),
  )
}

if (!Object.hasOwn(RouteDefinition.prototype, 'can')) {
  Object.defineProperty(RouteDefinition.prototype, 'can', {
    configurable: true,
    writable: true,
    enumerable: false,
    value(this: RouteDefinition, ability: string, ...models: (string | AnyClass)[]) {
      if (models.every((model) => typeof model === 'string')) {
        return this.middleware(`can:${[ability, ...models].join(',')}`)
      }
      const check: MiddlewareFunction = async (ctx, next) => {
        await authorizeRoute(ctx, ability, models)
        await next()
      }
      return this.middleware(check)
    },
  })
}

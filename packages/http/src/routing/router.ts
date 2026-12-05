import type { BindingKey, Constructor, Container } from '@amphion/core'
import type { HttpContext } from '../context.ts'
import {
  DuplicateRouteException,
  InvalidRouteException,
  RoutesCommittedException,
} from '../exceptions/errors.ts'
import {
  MethodNotAllowedHttpException,
  NotFoundHttpException,
} from '../exceptions/http-exception.ts'
import type {
  MiddlewareConfig,
  MiddlewareEntry,
  ResolvedMiddleware,
} from '../middleware/middleware.ts'
import { type ErrorRenderer, runPipeline } from '../middleware/pipeline.ts'
import { isForm } from '../request/body-parser.ts'
import { Response } from '../response/response.ts'
import { isClass } from '../support/is-class.ts'
import { FindMyWayMatcher, type Matcher, VERBS } from './matcher.ts'
import { PendingResource, type ResourceOptions } from './resource.ts'
import {
  EMPTY_GROUP,
  type GroupAttributes,
  type GroupContext,
  mergeGroup,
  Route,
  type RouteAction,
  type RouteDescription,
} from './route.ts'

/** Resolves a route parameter into a value, such as a model. `undefined` or `null` gives 404. */
export type RouteBinder = (value: string, ctx: HttpContext, field: string | undefined) => unknown

/**
 * A class `Route.model()` can bind: a model with `resolveRouteBinding(value, field)` (Laravel's
 * name), or with `findOrFail(value)`.
 */
export type BindableModel =
  | { resolveRouteBinding(value: string, field?: string): unknown }
  | { findOrFail(value: string): unknown }

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** The binder `Route.model()` and implicit binding use for a model class. */
function modelBinder(parameter: string, model: BindableModel): RouteBinder {
  return async (value, _ctx, field) => {
    const resolver = (model as { resolveRouteBinding?: (value: string, field?: string) => unknown })
      .resolveRouteBinding
    if (typeof resolver === 'function') return resolver.call(model, value, field)
    if (field !== undefined) {
      throw new InvalidRouteException(
        `{${parameter}:${field}} needs a resolveRouteBinding(value, field) method on the bound class.`,
      )
    }
    return (model as { findOrFail(value: string): unknown }).findOrFail(value)
  }
}

/**
 * The router, with Laravel's API. Define routes in `routes/web.ts` and `routes/api.ts` through
 * the `Route` facade:
 *
 * ```ts
 * Route.get('/', () => 'Hello')
 * Route.get('/users/{id}', [UsersController, 'show']).name('users.show').whereNumber('id')
 * Route.group({ prefix: '/admin', middleware: ['auth'], name: 'admin.' }, () => {
 *   Route.resource('posts', PostsController)
 * })
 * ```
 *
 * Routes are compiled into a radix tree (find-my-way) when the app has booted. After that, the
 * route list is fixed.
 */
export class Router {
  readonly #container: Container
  readonly #middleware: MiddlewareConfig
  readonly #routes: Route[] = []
  readonly #pending: PendingResource[] = []
  readonly #groups: GroupContext[] = []
  readonly #named = new Map<string, Route>()
  readonly #binders = new Map<string, RouteBinder>()
  #implicit: ((parameter: string) => BindableModel | undefined) | undefined
  readonly #stacks = new WeakMap<Route, readonly ResolvedMiddleware[]>()
  readonly #matcher: Matcher
  #fallback: Route | undefined
  #committed = false

  constructor(
    container: Container,
    middleware: MiddlewareConfig,
    matcher: Matcher = new FindMyWayMatcher(),
  ) {
    this.#container = container
    this.#middleware = middleware
    this.#matcher = matcher
  }

  // Defining routes ----------------------------------------------------------------------------

  get<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['GET'], uri, action)
  }

  post<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['POST'], uri, action)
  }

  put<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['PUT'], uri, action)
  }

  patch<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['PATCH'], uri, action)
  }

  delete<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['DELETE'], uri, action)
  }

  options<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(['OPTIONS'], uri, action)
  }

  /** A route for every method. */
  any<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.addRoute(VERBS, uri, action)
  }

  /** A route for the given methods: `Route.match(['GET', 'POST'], '/search', handler)`. */
  match<C extends object>(methods: readonly string[], uri: string, action: RouteAction<C>): Route {
    return this.addRoute(methods, uri, action)
  }

  /** Redirects one path to another (`302`, or `status`). */
  redirect(from: string, to: string, status = 302): Route {
    return this.any(from, ({ response }) => {
      response.redirect().away(to, status)
    })
  }

  /** Redirects one path to another with `301 Moved Permanently`. */
  permanentRedirect(from: string, to: string): Route {
    return this.redirect(from, to, 301)
  }

  /**
   * The route to run when nothing else matches, instead of a 404. It gets the middleware of the
   * groups it is defined in.
   */
  fallback<C extends object>(action: RouteAction<C>): Route {
    this.#assertOpen()
    this.#fallback = new Route(VERBS, '/', action as RouteAction, this.#group())
    return this.#fallback
  }

  /** Adds a route. The verb methods above call it. */
  addRoute<C extends object>(
    methods: readonly string[],
    uri: string,
    action: RouteAction<C>,
  ): Route {
    this.#assertOpen()
    const route = new Route(methods, uri, action as RouteAction, this.#group())
    this.#routes.push(route)
    return route
  }

  /**
   * Defines routes that share attributes. The callback may be async (for example an `import()`
   * of a route file); the returned promise then settles when it does.
   */
  group(attributes: GroupAttributes, routes: () => void): void
  group(attributes: GroupAttributes, routes: () => Promise<unknown>): Promise<void>
  group(attributes: GroupAttributes, routes: () => unknown): void | Promise<void> {
    this.#assertOpen()
    this.#groups.push(mergeGroup(this.#group(), attributes))
    let result: unknown
    try {
      result = routes()
    } catch (error) {
      this.#groups.pop()
      throw error
    }
    if (result instanceof Promise) {
      return result.then(
        () => {
          this.#groups.pop()
        },
        (error: unknown) => {
          this.#groups.pop()
          throw error
        },
      )
    }
    this.#groups.pop()
  }

  /** Starts a fluent group: `Route.prefix('/admin').middleware('auth').group(() => {...})`. */
  prefix(prefix: string): RouteRegistrar {
    return new RouteRegistrar(this).prefix(prefix)
  }

  /** Starts a fluent group with middleware. */
  middleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): RouteRegistrar {
    return new RouteRegistrar(this).middleware(...middleware)
  }

  /** Starts a fluent group with a name prefix. */
  name(prefix: string): RouteRegistrar {
    return new RouteRegistrar(this).name(prefix)
  }

  /** Starts a fluent group on a domain. */
  domain(domain: string): RouteRegistrar {
    return new RouteRegistrar(this).domain(domain)
  }

  /**
   * The seven REST routes of a resource controller: index, create, store, show, edit, update
   * and destroy. `photos.comments` nests: `/photos/{photo}/comments/{comment}`.
   */
  resource<C extends object>(name: string, controller: Constructor<C>): PendingResource {
    return this.#resource(name, controller, { api: false })
  }

  /** The five API routes of a resource controller (no `create` and `edit` forms). */
  apiResource<C extends object>(name: string, controller: Constructor<C>): PendingResource {
    return this.#resource(name, controller, { api: true })
  }

  // Route model binding ------------------------------------------------------------------------

  /**
   * Binds a parameter to a model class, like Laravel's `Route::model()`: `{post}` is replaced by
   * `Post.resolveRouteBinding(value, field)` or `Post.findOrFail(value)`. A missing record gives
   * a 404. Binding runs after the route's middleware, so authentication runs first.
   */
  model(parameter: string, model: BindableModel): void {
    this.bind(parameter, modelBinder(parameter, model))
  }

  /** Binds a parameter with a resolver, like Laravel's `Route::bind()`. */
  bind(parameter: string, resolver: RouteBinder): void {
    this.#assertOpen()
    this.#binders.set(parameter, resolver)
  }

  /**
   * Implicit route model binding, like Laravel's. `resolver` maps a parameter name to a model
   * class (`post` → `Post`), or undefined. A controller action that lists the model in its
   * `static methods` (Amphion's type-hint) gets the bound model as that argument, and
   * `ctx.params.post` holds it too:
   *
   * ```ts
   * static methods = { show: [Post] } as const
   * show(ctx: HttpContext, post: Post) {}
   * ```
   *
   * Closures and actions that do not list the model get the raw value, as in Laravel without a
   * type-hint. `@amphion/orm` sets the resolver up for the models in `app/Models`.
   */
  implicitBinding(resolver: (parameter: string) => BindableModel | undefined): void {
    this.#implicit = resolver
  }

  // Reading routes ---------------------------------------------------------------------------

  /** Every route, in the order they were defined. */
  getRoutes(): readonly Route[] {
    this.#flushResources()
    return this.#routes
  }

  /** The route with this name. */
  getByName(name: string): Route | undefined {
    this.#flushResources()
    if (!this.#committed) return this.#routes.find((route) => route.getName() === name)
    return this.#named.get(name)
  }

  /** True when a route has this name. */
  has(name: string): boolean {
    return this.getByName(name) !== undefined
  }

  /** The route list for `route:list` (Phase 3) and tools. */
  toJSON(): RouteDescription[] {
    return this.getRoutes().map((route) => route.toJSON())
  }

  /** True once {@link commit} has run. */
  get committed(): boolean {
    return this.#committed
  }

  /**
   * Compiles the routes and fixes the route list. The HTTP provider calls it once the app has
   * booted.
   */
  commit(): void {
    if (this.#committed) return
    this.#flushResources()
    for (const route of this.#routes) {
      const name = route.getName()
      if (name !== undefined) {
        if (this.#named.has(name)) {
          throw new DuplicateRouteException(`Two routes are named "${name}".`, {
            help: 'Route names must be unique, because route() looks them up by name.',
          })
        }
        this.#named.set(name, route)
      }
      this.#matcher.add(route)
      this.#stacks.set(route, this.#resolveStack(route))
      route.lock()
    }
    if (this.#fallback) {
      this.#stacks.set(this.#fallback, this.#resolveStack(this.#fallback))
      this.#fallback.lock()
    }
    this.#matcher.compile()
    this.#committed = true
  }

  // Dispatching ------------------------------------------------------------------------------

  /**
   * Matches the request, reads its body, runs the route's middleware and then its action. The
   * kernel calls it inside the global middleware.
   */
  async dispatch(ctx: HttpContext, renderError: ErrorRenderer): Promise<void> {
    const request = ctx.request
    // Read POST forms before matching, so `_method` can turn them into PUT, PATCH or DELETE.
    if (request.raw.method === 'POST' && isForm(request.raw)) await request.loadBody()

    const method = request.method()
    const path = request.pathname()
    const host = request.host()
    let match = this.#matcher.find(method, path, host)
    if (!match) {
      const allowed = this.#matcher.allowedMethods(path, host)
      if (allowed.length > 0) {
        if (method === 'OPTIONS') {
          ctx.response.header('allow', allowed.join(', ')).noContent()
          return
        }
        throw new MethodNotAllowedHttpException(allowed)
      }
      if (!this.#fallback) throw new NotFoundHttpException()
      match = { route: this.#fallback, params: {} }
    }

    const route = match.route
    ctx.route = route
    ctx.params = match.params
    if (route.parsesBody() && BODY_METHODS.has(method)) await request.loadBody()

    const stack = this.#stacks.get(route) ?? this.#resolveStack(route)
    await runPipeline(ctx, stack, () => this.#runAction(ctx, route), this.#container, renderError)
  }

  /**
   * Replaces route parameters by their bound models now, like Laravel's `SubstituteBindings`.
   * The router does it before the action anyway; middleware that needs the models earlier (the
   * `can` middleware) calls it. Running it twice changes nothing.
   */
  async substituteBindings(ctx: HttpContext): Promise<void> {
    if (ctx.route !== undefined) await this.#bindParameters(ctx, ctx.route)
  }

  async #runAction(ctx: HttpContext, route: Route): Promise<void> {
    await this.#bindParameters(ctx, route)
    const action = route.action
    let result: unknown
    if (typeof action === 'function' && !isClass(action)) {
      result = await (action as (ctx: HttpContext) => unknown)(ctx)
    } else {
      const [controller, method] = Array.isArray(action)
        ? (action as readonly [Constructor<object>, string])
        : [action as Constructor<object>, 'handle']
      const instance = await this.#container.makeAsync(controller)
      result = await this.#container.call(
        instance as Record<string, unknown>,
        method,
        [ctx],
        this.#boundModels(ctx, route),
      )
    }
    if (result !== undefined && result !== null && !(result instanceof Response)) {
      ctx.response.send(result)
    }
  }

  /**
   * The models a controller action asks for in `static methods` (`show: [Post]`), by route
   * parameter: `{post}` when the implicit binding resolver maps `post` to `Post`. Laravel binds
   * implicitly when the action type-hints the model; this list is Amphion's type-hint.
   */
  #implicitModels(route: Route): Map<string, BindableModel> {
    const found = new Map<string, BindableModel>()
    const implicit = this.#implicit
    const action = route.action
    if (implicit === undefined || (typeof action !== 'function' && !Array.isArray(action)))
      return found
    if (typeof action === 'function' && !isClass(action)) return found
    const [controller, method] = Array.isArray(action)
      ? (action as readonly [Constructor<object>, string])
      : [action as Constructor<object>, 'handle']
    const listed = (controller as { methods?: Record<string, readonly unknown[]> }).methods?.[
      method
    ]
    if (listed === undefined) return found
    for (const name of route.parameterNames) {
      if (this.#binders.has(name)) continue
      const model = implicit(name)
      if (model !== undefined && listed.includes(model)) found.set(name, model)
    }
    return found
  }

  async #bindParameters(ctx: HttpContext, route: Route): Promise<void> {
    if (this.#binders.size === 0 && this.#implicit === undefined) return
    const implicitModels = this.#implicitModels(route)
    for (const name of route.parameterNames) {
      const value = ctx.params[name]
      if (typeof value !== 'string') continue
      const model = implicitModels.get(name)
      const binder = this.#binders.get(name) ?? (model ? modelBinder(name, model) : undefined)
      if (binder === undefined) continue
      const bound = await binder(value, ctx, route.bindingFields[name])
      if (bound === undefined || bound === null) throw new NotFoundHttpException()
      ctx.params[name] = bound
    }
  }

  /**
   * The bound values an action receives through `static methods`, by class: every route
   * parameter bound (explicitly or implicitly) to an instance of a listed class.
   */
  #boundModels(ctx: HttpContext, route: Route): Map<BindingKey, unknown> | undefined {
    const action = route.action
    if (!Array.isArray(action) && !(typeof action === 'function' && isClass(action)))
      return undefined
    const [controller, method] = Array.isArray(action)
      ? (action as readonly [Constructor<object>, string])
      : [action as Constructor<object>, 'handle']
    const listed = (controller as { methods?: Record<string, readonly unknown[]> }).methods?.[
      method
    ]
    if (listed === undefined) return undefined
    let given: Map<BindingKey, unknown> | undefined
    // Implicit bindings are matched by name; explicit ones by the bound value's class.
    for (const [name, model] of this.#implicitModels(route)) {
      given ??= new Map()
      given.set(model as unknown as BindingKey, ctx.params[name])
    }
    for (const name of route.parameterNames) {
      const value = ctx.params[name]
      if (value === null || typeof value !== 'object') continue
      for (const entry of listed) {
        if (
          typeof entry === 'function' &&
          !given?.has(entry as BindingKey) &&
          value instanceof entry
        ) {
          given ??= new Map()
          given.set(entry as BindingKey, value)
        }
      }
    }
    return given
  }

  #resolveStack(route: Route): readonly ResolvedMiddleware[] {
    const stack = this.#middleware.resolve(route.getMiddleware())
    const excluded = route.getExcludedMiddleware()
    if (excluded.length === 0) return stack
    const skip = new Set(this.#middleware.resolve(excluded).map((entry) => entry.handler))
    return stack.filter((entry) => !skip.has(entry.handler))
  }

  #resource(
    name: string,
    controller: Constructor<object>,
    options: ResourceOptions,
  ): PendingResource {
    this.#assertOpen()
    const pending = new PendingResource(name, controller, options, this.#group())
    this.#pending.push(pending)
    return pending
  }

  #flushResources(): void {
    while (this.#pending.length > 0) {
      const pending = this.#pending.shift() as PendingResource
      this.#routes.push(...pending.register())
    }
  }

  #group(): GroupContext {
    return this.#groups.at(-1) ?? EMPTY_GROUP
  }

  #assertOpen(): void {
    if (this.#committed) {
      throw new RoutesCommittedException('Routes cannot be added after the router has started.')
    }
  }
}

/**
 * A group being built fluently, like Laravel's `RouteRegistrar`:
 * `Route.prefix('/admin').middleware('auth').name('admin.').group(() => {...})`.
 */
export class RouteRegistrar {
  readonly #router: Router
  readonly #attributes: GroupAttributes & {
    middleware: MiddlewareEntry[]
    where: Record<string, string>
  } = {
    middleware: [],
    where: {},
  }

  constructor(router: Router) {
    this.#router = router
  }

  prefix(prefix: string): this {
    this.#attributes.prefix = prefix
    return this
  }

  middleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): this {
    this.#attributes.middleware.push(...(middleware.flat() as MiddlewareEntry[]))
    return this
  }

  name(prefix: string): this {
    this.#attributes.name = prefix
    return this
  }

  as(prefix: string): this {
    return this.name(prefix)
  }

  domain(domain: string): this {
    this.#attributes.domain = domain
    return this
  }

  where(patterns: Record<string, string>): this {
    Object.assign(this.#attributes.where, patterns)
    return this
  }

  /** Defines the group's routes. */
  group(routes: () => void): void
  group(routes: () => Promise<unknown>): Promise<void>
  group(routes: () => unknown): void | Promise<void> {
    return this.#router.group(this.#attributes, routes as () => Promise<unknown>)
  }

  get<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.get(uri, action))
  }

  post<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.post(uri, action))
  }

  put<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.put(uri, action))
  }

  patch<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.patch(uri, action))
  }

  delete<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.delete(uri, action))
  }

  any<C extends object>(uri: string, action: RouteAction<C>): Route {
    return this.#one(() => this.#router.any(uri, action))
  }

  resource<C extends object>(name: string, controller: Constructor<C>): PendingResource {
    let pending: PendingResource | undefined
    this.#router.group(this.#attributes, () => {
      pending = this.#router.resource(name, controller)
    })
    return pending as PendingResource
  }

  apiResource<C extends object>(name: string, controller: Constructor<C>): PendingResource {
    let pending: PendingResource | undefined
    this.#router.group(this.#attributes, () => {
      pending = this.#router.apiResource(name, controller)
    })
    return pending as PendingResource
  }

  #one(define: () => Route): Route {
    let route: Route | undefined
    this.#router.group(this.#attributes, () => {
      route = define()
    })
    return route as Route
  }
}

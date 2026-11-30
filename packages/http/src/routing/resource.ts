import { type Constructor, Str } from '@amphion/core'
import { InvalidRouteException } from '../exceptions/errors.ts'
import type { MiddlewareEntry } from '../middleware/middleware.ts'
import { type GroupContext, Route, type RouteAction } from './route.ts'

/** The actions of a resource controller, in Laravel's order. */
export type ResourceAction = 'index' | 'create' | 'store' | 'show' | 'edit' | 'update' | 'destroy'

/** Whether a resource is an API resource (no `create` and `edit`). */
export interface ResourceOptions {
  api: boolean
}

const ALL: readonly ResourceAction[] = [
  'index',
  'create',
  'store',
  'show',
  'edit',
  'update',
  'destroy',
]
const API: readonly ResourceAction[] = ['index', 'store', 'show', 'update', 'destroy']

/**
 * The routes of `Route.resource()`, built when the router compiles, so the chained methods can
 * still change them: `Route.resource('photos', PhotosController).only(['index', 'show'])`.
 */
export class PendingResource {
  readonly #name: string
  readonly #controller: Constructor<object>
  readonly #group: GroupContext
  #actions: readonly ResourceAction[]
  readonly #names: Partial<Record<ResourceAction, string>> = {}
  #namePrefix: string | undefined
  readonly #parameters: Record<string, string> = {}
  readonly #middleware: MiddlewareEntry[] = []
  readonly #without: MiddlewareEntry[] = []
  readonly #where: Record<string, string> = {}
  #registered = false

  constructor(
    name: string,
    controller: Constructor<object>,
    options: ResourceOptions,
    group: GroupContext,
  ) {
    this.#name = name
    this.#controller = controller
    this.#group = group
    this.#actions = options.api ? API : ALL
  }

  /** Keeps only these actions. */
  only(actions: readonly ResourceAction[]): this {
    this.#actions = this.#actions.filter((action) => actions.includes(action))
    return this
  }

  /** Leaves out these actions. */
  except(actions: readonly ResourceAction[]): this {
    this.#actions = this.#actions.filter((action) => !actions.includes(action))
    return this
  }

  /** Renames routes: `.names({ index: 'photos.all' })`, or a new prefix: `.names('pictures')`. */
  names(names: string | Partial<Record<ResourceAction, string>>): this {
    if (typeof names === 'string') this.#namePrefix = names
    else Object.assign(this.#names, names)
    return this
  }

  /** Renames parameters: `.parameters({ photos: 'picture' })` gives `{picture}`. */
  parameters(parameters: Record<string, string>): this {
    Object.assign(this.#parameters, parameters)
    return this
  }

  /** Adds middleware to every route of the resource. */
  middleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): this {
    this.#middleware.push(...(middleware.flat() as MiddlewareEntry[]))
    return this
  }

  /** Skips middleware on every route of the resource. */
  withoutMiddleware(...middleware: (MiddlewareEntry | readonly MiddlewareEntry[])[]): this {
    this.#without.push(...(middleware.flat() as MiddlewareEntry[]))
    return this
  }

  /** Parameter patterns for every route of the resource. */
  where(patterns: Record<string, string>): this {
    Object.assign(this.#where, patterns)
    return this
  }

  /** Builds the routes. The router calls it once. */
  register(): Route[] {
    if (this.#registered) return []
    this.#registered = true

    // `photos.comments` → `/photos/{photo}/comments`, names `photos.comments.*`.
    const segments = this.#name.split('.')
    const last = segments.pop() as string
    const base = segments.map((segment) => `${segment}/{${this.#parameter(segment)}}`).join('/')
    const collection = base === '' ? `/${last}` : `/${base}/${last}`
    const member = `${collection}/{${this.#parameter(last)}}`
    const prefix = this.#namePrefix ?? this.#name

    const routes: Route[] = []
    for (const action of this.#actions) {
      const prototype = this.#controller.prototype as Record<string, unknown>
      if (typeof prototype[action] !== 'function') {
        throw new InvalidRouteException(
          `${this.#controller.name} has no ${action}() method, which Route.resource('${this.#name}') needs.`,
          {
            help: `Add the method, or limit the routes with .only([...]) or .except(['${action}']).`,
          },
        )
      }
      const [methods, uri] = definition(action, collection, member)
      const route = new Route(
        methods,
        uri,
        [this.#controller, action] as unknown as RouteAction,
        this.#group,
      )
      route.name(this.#names[action] ?? `${prefix}.${action}`)
      if (this.#middleware.length > 0) route.middleware(this.#middleware)
      if (this.#without.length > 0) route.withoutMiddleware(this.#without)
      if (Object.keys(this.#where).length > 0) route.where(this.#where)
      routes.push(route)
    }
    return routes
  }

  #parameter(resource: string): string {
    return this.#parameters[resource] ?? Str.singular(resource).replace(/-/g, '_')
  }
}

function definition(
  action: ResourceAction,
  collection: string,
  member: string,
): [string[], string] {
  switch (action) {
    case 'index':
      return [['GET'], collection]
    case 'create':
      return [['GET'], `${collection}/create`]
    case 'store':
      return [['POST'], collection]
    case 'show':
      return [['GET'], member]
    case 'edit':
      return [['GET'], `${member}/edit`]
    case 'update':
      return [['PUT', 'PATCH'], member]
    case 'destroy':
      return [['DELETE'], member]
  }
}

import FindMyWay from 'find-my-way'
import { DuplicateRouteException, InvalidRouteException } from '../exceptions/errors.ts'
import type { Route } from './route.ts'

/** A matched route and its parameters (decoded). */
export interface RouteMatch {
  route: Route
  params: Record<string, string>
}

/**
 * Finds the route for a request. The router compiles routes into it; it is an interface so the
 * matching library (find-my-way today) stays replaceable.
 */
export interface Matcher {
  add(route: Route): void
  find(method: string, path: string, host: string): RouteMatch | undefined
  /** The methods that would match the path, for `405 Method Not Allowed` and `OPTIONS`. */
  allowedMethods(path: string, host: string): string[]
  /** Called once every route is added. */
  compile(): void
}

/** The methods `Route.any()` answers, as in Laravel. */
export const VERBS: readonly string[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']

type Tree = ReturnType<typeof FindMyWay>
type HTTPMethod = Parameters<Tree['find']>[0]

interface Store {
  route: Route
  /** The parameter that a trailing `.*` pattern turned into find-my-way's `*`. */
  wildcard: string | undefined
}

interface DomainTree {
  pattern: RegExp
  names: string[]
  tree: Tree
}

const noop = (): void => {}

function newTree(): Tree {
  return FindMyWay({
    ignoreTrailingSlash: true,
    ignoreDuplicateSlashes: true,
    caseSensitive: true,
    maxParamLength: 500,
  })
}

/** The {@link Matcher} on find-my-way, the radix-tree router behind Fastify. */
export class FindMyWayMatcher implements Matcher {
  readonly #tree: Tree = newTree()
  readonly #domains = new Map<string, DomainTree>()

  add(route: Route): void {
    const domain = route.getDomain()
    const tree = domain === undefined ? this.#tree : this.#domainTree(domain).tree
    const methods = new Set(route.methods)
    if (methods.has('GET')) methods.add('HEAD')
    for (const variant of compileVariants(route)) {
      try {
        tree.on([...methods] as HTTPMethod[], variant.path, noop, {
          route,
          wildcard: variant.wildcard,
        } satisfies Store)
      } catch (error) {
        const message = (error as Error).message
        if (/already declared/.test(message)) {
          throw new DuplicateRouteException(
            `Another route already answers ${[...methods].join('|')} ${route.uri}${domain ? ` on ${domain}` : ''}.`,
            { help: 'Remove one of the two routes, or give one a different path or method.' },
          )
        }
        throw new InvalidRouteException(`The route ${route.uri} is invalid: ${message}`, {
          cause: error,
        })
      }
    }
  }

  find(method: string, path: string, host: string): RouteMatch | undefined {
    if (this.#domains.size > 0) {
      const lowerHost = host.toLowerCase()
      for (const domain of this.#domains.values()) {
        const hostMatch = domain.pattern.exec(lowerHost)
        if (!hostMatch) continue
        const found = lookup(domain.tree, method, path)
        if (!found) continue
        domain.names.forEach((name, index) => {
          found.params[name] = hostMatch[index + 1] as string
        })
        return found
      }
    }
    return lookup(this.#tree, method, path)
  }

  allowedMethods(path: string, host: string): string[] {
    return VERBS.filter((method) => this.find(method, path, host) !== undefined)
  }

  compile(): void {
    this.#tree.compile()
    for (const domain of this.#domains.values()) domain.tree.compile()
  }

  #domainTree(domain: string): DomainTree {
    let entry = this.#domains.get(domain)
    if (!entry) {
      const names: string[] = []
      const source = domain
        .toLowerCase()
        .split(/(\{\w+\})/)
        .map((part) => {
          const param = /^\{(\w+)\}$/.exec(part)
          if (!param) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          names.push(param[1] as string)
          return '([^.]+)'
        })
        .join('')
      entry = { pattern: new RegExp(`^${source}(?::\\d+)?$`), names, tree: newTree() }
      this.#domains.set(domain, entry)
    }
    return entry
  }
}

function lookup(tree: Tree, method: string, path: string): RouteMatch | undefined {
  const found = tree.find(method as HTTPMethod, path)
  if (!found) return undefined
  const store = found.store as Store
  const params: Record<string, string> = {}
  for (const [name, value] of Object.entries(found.params)) {
    if (value === undefined) continue
    params[name === '*' && store.wildcard ? store.wildcard : name] = value
  }
  return { route: store.route, params }
}

/**
 * Turns a route URI into find-my-way paths. `{id}` becomes `:id`, a `where()` pattern becomes
 * `:id(pattern)`, a trailing parameter with the pattern `.*` becomes `*`, and trailing optional
 * parameters give one path per length: `/posts/{id?}` → `/posts` and `/posts/:id`.
 */
export function compileVariants(route: Route): { path: string; wildcard: string | undefined }[] {
  const segments = route.uri.split('/').slice(1)
  const wheres = route.getWheres()
  const firstOptional = segments.findIndex((segment) => /\?\}/.test(segment))
  if (firstOptional !== -1) {
    for (const segment of segments.slice(firstOptional)) {
      if (!/^\{\w+(?::\w+)?\?\}$/.test(segment)) {
        throw new InvalidRouteException(
          `In ${route.uri}, only the last path segments can be optional parameters.`,
          { help: 'Move the optional parameters to the end, or make them required.' },
        )
      }
    }
  }

  const lengths =
    firstOptional === -1
      ? [segments.length]
      : Array.from({ length: segments.length - firstOptional + 1 }, (_, i) => firstOptional + i)

  return lengths.map((length) => {
    let wildcard: string | undefined
    const compiled = segments.slice(0, length).map((segment, index) =>
      segment
        .split(/(\{\w+(?::\w+)?\??\})/)
        .map((part) => {
          const param = /^\{(\w+)(?::\w+)?\??\}$/.exec(part)
          if (!param) return part.replace(/:/g, '::')
          const name = param[1] as string
          const pattern = wheres[name]
          if (pattern === '.*' || pattern === '.+') {
            if (index !== length - 1 || segment !== part) {
              throw new InvalidRouteException(
                `In ${route.uri}, the parameter {${name}} matches slashes, so it must be the whole last segment.`,
              )
            }
            wildcard = name
            return '*'
          }
          return pattern === undefined ? `:${name}` : `:${name}(${pattern})`
        })
        .join(''),
    )
    return { path: `/${compiled.join('/')}`, wildcard }
  })
}

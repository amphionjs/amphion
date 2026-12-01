import { Command, type Style } from '@amphion/cli'
import type { RouteDescription } from '../routing/route.ts'
import { Router } from '../routing/router.ts'

const METHOD_STYLES: Record<string, Style> = {
  GET: 'blue',
  HEAD: 'gray',
  POST: 'yellow',
  PUT: 'yellow',
  PATCH: 'yellow',
  DELETE: 'red',
  OPTIONS: 'gray',
}

/** Lists the routes, like Laravel's `route:list`. `--json` prints `router.toJSON()`. */
export default class RouteListCommand extends Command {
  static signature = `route:list
    {--method= : Only routes for this HTTP method}
    {--name= : Only routes whose name contains this text}
    {--path= : Only routes whose URI contains this text}`
  static description = 'List all registered routes'

  handle(): void {
    const method = this.option<string | null>('method')?.toUpperCase()
    const name = this.option<string | null>('name')
    const path = this.option<string | null>('path')
    const routes = this.app
      .make(Router)
      .toJSON()
      .filter((route) => method === undefined || route.methods.includes(method))
      .filter((route) => name === null || (route.name ?? '').includes(name))
      .filter((route) => path === null || route.uri.includes(path))
      .sort(
        (a, b) =>
          a.uri.localeCompare(b.uri) || (a.methods[0] ?? '').localeCompare(b.methods[0] ?? ''),
      )

    if (this.wantsJson()) {
      this.json(routes)
      return
    }
    if (routes.length === 0) {
      this.warn(
        method === undefined && name === null && path === null
          ? "Your application doesn't have any routes."
          : "Your application doesn't have any routes matching the given criteria.",
      )
      return
    }

    const methodWidth = Math.max(...routes.map((route) => methodsOf(route).length)) + 2
    this.newLine()
    for (const route of routes) this.#print(route, methodWidth)
    this.newLine()
    this.line(`Showing [${routes.length}] routes`.padStart(this.output.columns - 2), 'gray')
    this.newLine()
  }

  #print(route: RouteDescription, methodWidth: number): void {
    const methods = methodsOf(route)
      .split('|')
      .map((verb) => this.output.style(METHOD_STYLES[verb] ?? 'white', verb))
      .join(this.output.style('gray', '|'))
    const padding = ' '.repeat(methodWidth - methodsOf(route).length)
    const uri = (route.domain ? `${route.domain}${route.uri}` : route.uri).replace(/^\/(?=.)/, '')
    const action = route.name ? `${route.name} › ${route.action}` : route.action
    this.output.twoColumn(`${methods}${padding}${uri}`, this.output.style('gray', action))
    if (this.output.verbose && route.middleware.length > 0) {
      this.line(
        `${' '.repeat(methodWidth + 2)}${this.output.style('gray', `⇂ ${route.middleware.join(', ')}`)}`,
      )
    }
  }
}

function methodsOf(route: RouteDescription): string {
  return route.methods.join('|')
}

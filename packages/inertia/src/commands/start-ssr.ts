import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Command } from '@amphion/cli'
import type { ConfigPath } from '@amphion/core'
import type { InertiaConfig } from '../config.ts'

/**
 * Starts a separate Inertia SSR server with the app's SSR bundle, for apps that set `ssr.url`
 * in `config/inertia.ts` (by default Amphion renders in its own process and needs none). It uses
 * `createServer()` from `@inertiajs/react/server`, installed in the app.
 */
export default class InertiaStartSsrCommand extends Command {
  static signature = `inertia:start-ssr
    {--port= : The port (default: the port in ssr.url, else 13714)}`
  static description = 'Start the Inertia SSR server'

  async handle(): Promise<number> {
    const config = (this.app.config.get('inertia' as ConfigPath) ?? {}) as InertiaConfig
    const bundle = this.app.makePath(config.ssr?.bundle ?? 'bootstrap/ssr/ssr.js')
    if (!existsSync(bundle)) {
      this.fail(`Inertia SSR bundle not found at ${bundle}. Build it with \`vite build --ssr\`.`)
    }
    const url = config.ssr?.url === undefined ? undefined : new URL(config.ssr.url)
    const configured = url?.port
    // Inertia listens on every interface by default; the app talks to it locally.
    const host = url?.hostname.replace(/^\[|\]$/g, '') || '127.0.0.1'
    const port = Number(this.option('port') ?? (configured || 13714))
    if (!Number.isInteger(port) || port <= 0 || port > 65535) this.fail(`"${port}" is not a port.`)

    let serverModule: string
    try {
      serverModule = createRequire(this.app.makePath('package.json')).resolve(
        '@inertiajs/react/server',
      )
    } catch {
      this.fail('@inertiajs/react is not installed in this app.')
    }
    const { default: createServer } = (await import(pathToFileURL(serverModule).href)) as {
      default: (render: unknown, options?: { port?: number; host?: string }) => unknown
    }
    const module = (await import(pathToFileURL(bundle).href)) as { default?: unknown }
    if (typeof module.default !== 'function')
      this.fail(`${bundle} does not default-export a render function.`)
    createServer(module.default, { port, host })
    this.info(`Inertia SSR server started on ${host}:${port}.`)
    // The server keeps the process alive until it is stopped.
    await new Promise<never>(() => {})
    return 0
  }
}

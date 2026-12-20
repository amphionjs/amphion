import type { AddressInfo } from 'node:net'
import { type ConfigPath, ServiceProvider } from '@amphion/core'
import { HttpServer, SecurityHeaders } from '@amphion/http'
import { READY_PATH } from './plugin.ts'
import { Vite } from './vite.ts'

/** `config/vite.ts`, all optional. */
export interface ViteConfig {
  /** The build folder inside `public/`. Default: `build`. */
  buildDirectory?: string
  /** The dev server's hot file. Default: `public/hot`. */
  hotFile?: string
}

/**
 * Registers {@link Vite}. While the dev server runs, it adds the dev server's origin to the
 * Content Security Policy, so development works under the same policy as production, and tells
 * the dev server each time the app's HTTP server listens, so the browser reloads once a
 * restarted server is ready.
 */
export class ViteServiceProvider extends ServiceProvider {
  register(): void {
    const app = this.app
    app.singleton(Vite, () => {
      const config = (app.config.get('vite' as ConfigPath) ?? {}) as ViteConfig
      return new Vite({
        publicPath: app.publicPath(),
        ...(config.buildDirectory === undefined ? {} : { buildDirectory: config.buildDirectory }),
        ...(config.hotFile === undefined ? {} : { hotFile: app.makePath(config.hotFile) }),
        // A production build does not change while the server runs.
        watch: !app.isProduction(),
      })
    })
    app.resolving(HttpServer, (http) => {
      http.server.once('listening', () => {
        if (app.isProduction() || app.inTesting()) return
        const vite = app.make(Vite)
        if (vite.isRunningHot()) notifyDevServer(vite.hotUrl(), http.server.address())
      })
    })
  }

  boot(): void {
    const app = this.app
    if (app.isProduction() || !app.bound(SecurityHeaders)) return
    const vite = app.make(Vite)
    app.make(SecurityHeaders).contribute(() => vite.cspSources())
  }
}

/** The listening address → the host the dev server can reach the app at. */
const LOCAL_HOSTS: Record<string, string | undefined> = {
  '::': 'localhost',
  '0.0.0.0': 'localhost',
  '127.0.0.1': '127.0.0.1',
  '::1': '[::1]',
}

/** Tells Vite's dev server that the app listens, with the app's local URL. Errors are ignored. */
function notifyDevServer(hotUrl: string, address: AddressInfo | string | null): void {
  let url = ''
  if (address !== null && typeof address === 'object') {
    const host = LOCAL_HOSTS[address.address]
    if (host !== undefined) url = `?url=${encodeURIComponent(`http://${host}:${address.port}`)}`
  }
  fetch(`${hotUrl}${READY_PATH}${url}`, { method: 'POST', signal: AbortSignal.timeout(2000) })
    .then((response) => response.body?.cancel())
    .catch(() => {})
}

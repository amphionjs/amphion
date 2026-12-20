import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { type AddressInfo, connect } from 'node:net'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type { Plugin, ResolvedConfig, UserConfig } from 'vite'

/** Options for the {@link amphion} Vite plugin. */
export interface AmphionPluginOptions {
  /** The entry points: `resources/js/app.tsx`, and any stylesheet loaded on its own. */
  input: string | string[]
  /** The SSR entry, built with `vite build --ssr`: `resources/js/ssr.tsx`. */
  ssr?: string
  /** The app's public folder. Default: `public`. */
  publicDirectory?: string
  /** The build folder inside it. Default: `build`. */
  buildDirectory?: string
  /** Where the SSR bundle goes. Default: `bootstrap/ssr`. */
  ssrOutputDirectory?: string
  /** The file the dev server's URL is written to. Default: `public/hot`. */
  hotFile?: string
  /**
   * Reload the browser when server code changes: `true` watches `app/`, `routes/`, `lang/`,
   * `config/` and `resources/views/`; a list names other folders; `false` never reloads.
   * Default: `true`.
   *
   * The browser reloads once the restarted server listens again: `@amphion/vite`'s provider
   * tells the dev server so. A change the server does not restart for (a translation no request
   * has loaded yet) reloads once the app answers.
   */
  refresh?: boolean | string[]
  /**
   * For a change the app does not restart for: milliseconds to wait for its ready call before
   * reloading anyway (once it answers). Longer than a restart takes to begin: `node --watch`
   * stops the old server about 200 ms after the change. Default: 1000.
   */
  refreshDelay?: number
}

const PLACEHOLDER = '__amphion_vite_placeholder__'
const REFRESH = ['app', 'routes', 'lang', 'config', 'resources/views']
/** The dev server's endpoint the app calls once it listens (`?url=` names the app). */
export const READY_PATH = '/__amphion/ready'
/** How long to wait for a restarting app to answer before reloading anyway. */
const RESTART_TIMEOUT = 10_000
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** The app's address from the ready call: only a local http(s) URL, as the dev server is local. */
function appAddress(url: string | null): { host: string; port: number } | undefined {
  if (url === null || !URL.canParse(url)) return undefined
  const parsed = new URL(url)
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOOPBACK.has(parsed.hostname)) {
    return undefined
  }
  const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80))
  return { host: parsed.hostname.replace(/^\[|\]$/g, ''), port }
}

/** True when something accepts connections at the address (the app has started listening). */
function answers(address: { host: string; port: number }): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect(address.port, address.host)
    socket.setTimeout(1000)
    socket.once('connect', () => {
      socket.destroy()
      done(true)
    })
    socket.once('error', () => done(false))
    socket.once('timeout', () => {
      socket.destroy()
      done(false)
    })
  })
}

/**
 * The Vite plugin for Amphion apps, like `laravel-vite-plugin`:
 *
 * ```ts
 * // vite.config.ts
 * import react from '@vitejs/plugin-react'
 * import { defineConfig } from 'vite'
 * import amphion from '@amphion/vite/plugin'
 *
 * export default defineConfig({
 *   plugins: [amphion({ input: 'resources/js/app.tsx', ssr: 'resources/js/ssr.tsx' }), react()],
 * })
 * ```
 *
 * - `vite build` writes hashed files and `manifest.json` to `public/build`;
 * - `vite build --ssr` writes the SSR bundle to `bootstrap/ssr/ssr.js`;
 * - `vite` (the dev server) writes its URL to `public/hot`, which tells the server-side `Vite`
 *   helper to load the files from it, and deletes it on exit;
 * - a change to server code (routes, controllers, translations) reloads the browser, once the
 *   restarted server listens again.
 */
export default function amphion(options: AmphionPluginOptions): Plugin {
  const publicDirectory = options.publicDirectory ?? 'public'
  const buildDirectory = (options.buildDirectory ?? 'build').replace(/^\/+|\/+$/g, '')
  const ssrOutputDirectory = options.ssrOutputDirectory ?? 'bootstrap/ssr'
  const hotFile = options.hotFile ?? `${publicDirectory}/hot`
  const refresh =
    options.refresh === false
      ? []
      : options.refresh === true || options.refresh === undefined
        ? REFRESH
        : options.refresh
  const delay = options.refreshDelay ?? 1000
  let resolved: ResolvedConfig
  let devUrl: string | undefined

  return {
    name: 'amphion',
    enforce: 'post',

    config(user, { command, isSsrBuild }): UserConfig {
      const ssr = isSsrBuild === true || (user.build?.ssr ?? false) !== false
      const input = ssr ? (options.ssr ?? options.input) : options.input
      if (ssr && options.ssr === undefined && typeof user.build?.ssr !== 'string') {
        throw new Error(
          'amphion(): set the `ssr` option (resources/js/ssr.tsx) for `vite build --ssr`.',
        )
      }
      return {
        base: user.base ?? (command === 'build' ? `/${buildDirectory}/` : ''),
        // public/ is the app's, served by Amphion: Vite must not copy it into the build.
        publicDir: user.publicDir ?? false,
        build: {
          manifest: user.build?.manifest ?? (ssr ? false : 'manifest.json'),
          outDir:
            user.build?.outDir ??
            (ssr ? ssrOutputDirectory : `${publicDirectory}/${buildDirectory}`),
          emptyOutDir: user.build?.emptyOutDir ?? true,
          rolldownOptions: { input: user.build?.rolldownOptions?.input ?? input },
          ...(ssr
            ? {
                ssr: typeof user.build?.ssr === 'string' ? user.build.ssr : (options.ssr as string),
              }
            : {}),
        },
        server: {
          origin: user.server?.origin ?? PLACEHOLDER,
          // The app's pages load the scripts from another origin than Vite's.
          cors: user.server?.cors ?? {
            origin: /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/,
          },
        },
      }
    },

    configResolved(config) {
      resolved = config
    },

    // Asset URLs in CSS and JS point at the dev server, whose address is known only once it listens.
    transform(code) {
      if (resolved.command === 'serve' && devUrl !== undefined && code.includes(PLACEHOLDER)) {
        return code.replaceAll(PLACEHOLDER, devUrl)
      }
      return undefined
    },

    configureServer(server) {
      const root = resolved.root
      const hot = resolve(root, hotFile)
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address() as AddressInfo | null
        if (address === null || typeof address !== 'object') return
        const protocol = resolved.server.https ? 'https' : 'http'
        const configured = resolved.server.host
        const host =
          typeof configured === 'string' && configured !== '0.0.0.0' && configured !== '::'
            ? configured
            : address.family === 'IPv6' || address.address === '::1'
              ? 'localhost'
              : address.address === '127.0.0.1' || address.address === '0.0.0.0'
                ? 'localhost'
                : address.address
        devUrl = `${protocol}://${host}:${address.port}`
        mkdirSync(dirname(hot), { recursive: true })
        writeFileSync(hot, devUrl)
      })
      const clean = () => {
        if (existsSync(hot)) rmSync(hot, { force: true })
      }
      server.httpServer?.once('close', clean)
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
        process.once(signal, () => {
          clean()
          process.exit()
        })
      }
      process.once('exit', clean)

      // A fixed delay is a race: `node --watch` takes about a second to restart the app, and a
      // browser that reloads before that gets "connection refused". So the app says when it
      // listens again (the provider calls READY_PATH), and the reload waits for that.
      let app: { host: string; port: number } | undefined
      let timer: NodeJS.Timeout | undefined
      let generation = 0
      const reload = () => {
        generation++
        clearTimeout(timer)
        server.ws.send({ type: 'full-reload', path: '*' })
      }
      server.middlewares.use(READY_PATH, (request, response) => {
        if (request.method !== 'POST') {
          response.statusCode = 405
          response.end()
          return
        }
        const url = new URL(request.url ?? '/', 'http://localhost').searchParams.get('url')
        app = appAddress(url) ?? app
        response.statusCode = 204
        response.end()
        if (refresh.length > 0) reload()
      })

      if (refresh.length === 0) return
      const folders = refresh.map((folder) => resolve(root, folder))
      server.watcher.add(folders)
      server.watcher.on('change', (file) => {
        const inside = folders.some((folder) => {
          const path = relative(folder, file)
          return path !== '' && !path.startsWith('..') && !isAbsolute(path)
        })
        if (!inside) return
        const mine = ++generation
        clearTimeout(timer)
        // For a change the app does not restart for: reload once it answers. When it does
        // restart, its ready call reloads first and this gives up. (Checking sooner cannot tell
        // the old server, still up for a moment, from the new one.)
        timer = setTimeout(async () => {
          const deadline = Date.now() + RESTART_TIMEOUT
          while (app !== undefined && Date.now() < deadline && !(await answers(app))) {
            await new Promise((wait) => setTimeout(wait, 100))
            if (generation !== mine) return
          }
          if (generation === mine) reload()
        }, delay)
      })
    },
  }
}

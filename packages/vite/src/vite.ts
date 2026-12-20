import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { Exception } from '@amphion/core'
import { type CspSources, cspNonce, html, raw, type SafeHtml } from '@amphion/http'

/** The build manifest has no entry for a file the page asked for, or does not exist. */
export class ViteManifestException extends Exception {
  static override code: string | undefined = 'E_VITE_MANIFEST_MISSING'
  static override help: string | undefined =
    'Run `vite build` for production, or `node lyre.ts serve` (which starts Vite) in development.'
}

/** One entry of Vite's `manifest.json`. */
export interface ManifestChunk {
  file: string
  src?: string
  isEntry?: boolean
  imports?: string[]
  dynamicImports?: string[]
  css?: string[]
  assets?: string[]
}

/** Vite's `manifest.json`: source path → chunk. */
export type Manifest = Record<string, ManifestChunk>

/** Where {@link Vite} finds the dev server and the build. */
export interface ViteOptions {
  /** The app's `public/` folder. */
  publicPath: string
  /** The build folder inside `public/`. Default: `build`. */
  buildDirectory?: string
  /** The file the Vite plugin writes while the dev server runs. Default: `public/hot`. */
  hotFile?: string
  /** Reads the files again when they change. Default: on (the manifest is cached by mtime). */
  watch?: boolean
}

const CSS = /\.(css|less|sass|scss|styl|stylus|pcss|postcss)(\?|$)/

/**
 * Prints the tags that load the app's scripts and styles, like Laravel's `@vite` directive.
 *
 * - **Development:** the Vite plugin writes the dev server's URL to `public/hot`, and the tags
 *   point at the dev server (with `@vite/client` for hot updates).
 * - **Production:** the tags point at the hashed files in `public/build`, read from Vite's
 *   `manifest.json`, with `modulepreload` links for the imports and the CSS of every chunk.
 *
 * Inline scripts carry the response's CSP nonce, and a `<meta property="csp-nonce">` tells Vite's
 * client the nonce for the styles it injects in development, so the default policy needs no
 * `'unsafe-inline'`.
 */
export class Vite {
  readonly #public: string
  readonly #buildDirectory: string
  readonly #hotFile: string
  readonly #watch: boolean
  #manifest: { mtime: number; value: Manifest; hash: string } | undefined
  #disabled = false

  constructor(options: ViteOptions) {
    this.#public = options.publicPath
    this.#buildDirectory = (options.buildDirectory ?? 'build').replace(/^\/+|\/+$/g, '')
    this.#hotFile = options.hotFile ?? `${this.#public}/hot`
    this.#watch = options.watch ?? true
  }

  /**
   * Prints no tags and needs no build, like Laravel's `withoutVite()` in tests: pages render
   * without their scripts, and `asset()` returns the path as given.
   */
  withoutVite(): this {
    this.#disabled = true
    return this
  }

  /** Undoes {@link withoutVite}. */
  withVite(): this {
    this.#disabled = false
    return this
  }

  /** True while the Vite dev server runs (the hot file exists). */
  isRunningHot(): boolean {
    return !this.#disabled && existsSync(this.#hotFile)
  }

  /** The dev server's URL, such as `http://localhost:5173`. */
  hotUrl(): string {
    return readFileSync(this.#hotFile, 'utf8').trim().replace(/\/+$/, '')
  }

  /**
   * The tags for the given entry points (`resources/js/app.tsx`, `resources/css/app.css`):
   * module scripts, stylesheets and `modulepreload` links, plus the nonce meta tag.
   */
  tags(entries: string | readonly string[]): SafeHtml {
    if (this.#disabled) return raw('')
    const list = typeof entries === 'string' ? [entries] : entries
    const nonce = nonceOrUndefined()
    const attr = nonceAttribute(nonce)
    const meta = nonce === undefined ? '' : html`<meta property="csp-nonce"${attr}>`

    if (this.isRunningHot()) {
      const url = this.hotUrl()
      const tags = ['@vite/client', ...list].map((entry) =>
        CSS.test(entry)
          ? html`<link rel="stylesheet" href="${url}/${entry}">`
          : html`<script type="module" src="${url}/${entry}"${attr}></script>`,
      )
      return html`${meta}${tags}`
    }

    const manifest = this.manifest()
    const preloads = new Set<string>()
    const styles = new Set<string>()
    const scripts: SafeHtml[] = []
    for (const entry of list) {
      const chunk = this.#chunk(manifest, entry)
      const visit = (current: ManifestChunk, seen: Set<string>) => {
        for (const css of current.css ?? []) styles.add(this.#url(css))
        for (const name of current.imports ?? []) {
          if (seen.has(name)) continue
          seen.add(name)
          const imported = manifest[name]
          if (imported === undefined) continue
          preloads.add(this.#url(imported.file))
          visit(imported, seen)
        }
      }
      visit(chunk, new Set())
      if (CSS.test(chunk.file)) styles.add(this.#url(chunk.file))
      else scripts.push(html`<script type="module" src="${this.#url(chunk.file)}"${attr}></script>`)
    }
    return html`${meta}${[...styles].map((href) => html`<link rel="stylesheet" href="${href}">`)}${[
      ...preloads,
    ].map((href) => html`<link rel="modulepreload" href="${href}"${attr}>`)}${scripts}`
  }

  /**
   * The React Refresh preamble `@vitejs/plugin-react` needs when the page is not served by Vite
   * (Laravel's `@viteReactRefresh`). Prints nothing without the dev server. Put it before
   * {@link tags}.
   */
  reactRefresh(): SafeHtml {
    if (!this.isRunningHot()) return raw('')
    const url = this.hotUrl()
    const attr = nonceAttribute(nonceOrUndefined())
    // The URL is in a JS string inside a script element: JSON-encode it and escape `<`.
    const source = JSON.stringify(`${url}/@react-refresh`).replace(/</g, '\\u003c')
    return html`<script type="module"${attr}>${raw(
      `import RefreshRuntime from ${source}
RefreshRuntime.injectIntoGlobalHook(window)
window.$RefreshReg$ = () => {}
window.$RefreshSig$ = () => (type) => type
window.__vite_plugin_react_preamble_installed__ = true`,
    )}</script>`
  }

  /** The URL of a file Vite processed: `asset('resources/images/logo.png')`. */
  asset(path: string): string {
    if (this.#disabled) return path
    if (this.isRunningHot()) return `${this.hotUrl()}/${path.replace(/^\/+/, '')}`
    return this.#url(this.#chunk(this.manifest(), path).file)
  }

  /** The build manifest. Throws `E_VITE_MANIFEST_MISSING` when there is no build. */
  manifest(): Manifest {
    return this.#readManifest().value
  }

  /**
   * A hash of the build manifest, which changes with every build: Inertia's asset version. In
   * development (or without a build) `undefined`.
   */
  manifestHash(): string | undefined {
    if (this.#disabled) return undefined
    if (this.isRunningHot() || !existsSync(this.#manifestPath())) return undefined
    return this.#readManifest().hash
  }

  /**
   * The CSP sources the dev server needs: its origin for scripts, styles, images and fonts, and
   * its WebSocket for hot updates. `undefined` without the dev server.
   */
  cspSources(): CspSources | undefined {
    if (!this.isRunningHot()) return undefined
    let origin: URL
    try {
      origin = new URL(this.hotUrl())
    } catch {
      return undefined
    }
    const http = origin.origin
    const ws = `${origin.protocol === 'https:' ? 'wss' : 'ws'}://${origin.host}`
    return {
      'script-src': [http],
      'style-src': [http],
      'img-src': [http, 'data:'],
      'font-src': [http],
      'connect-src': [http, ws],
    }
  }

  #manifestPath(): string {
    return `${this.#public}/${this.#buildDirectory}/manifest.json`
  }

  #readManifest(): { value: Manifest; hash: string } {
    const path = this.#manifestPath()
    if (this.#manifest !== undefined && !this.#watch) return this.#manifest
    let mtime: number
    try {
      mtime = statSync(path).mtimeMs
    } catch {
      throw new ViteManifestException(`Vite manifest not found at ${path}.`)
    }
    if (this.#manifest?.mtime === mtime) return this.#manifest
    const text = readFileSync(path, 'utf8')
    this.#manifest = {
      mtime,
      value: JSON.parse(text) as Manifest,
      hash: createHash('sha256').update(text).digest('hex').slice(0, 32),
    }
    return this.#manifest
  }

  #chunk(manifest: Manifest, entry: string): ManifestChunk {
    const chunk = manifest[entry]
    if (chunk === undefined) {
      throw new ViteManifestException(`Unable to locate file in Vite manifest: ${entry}.`)
    }
    return chunk
  }

  #url(file: string): string {
    return `/${this.#buildDirectory}/${file}`
  }
}

/** ` nonce="…"`, or nothing without a nonce. */
function nonceAttribute(nonce: string | undefined): SafeHtml {
  return nonce === undefined ? raw('') : html` nonce="${nonce}"`
}

/** The response's nonce inside a request; none outside one (a console command rendering HTML). */
function nonceOrUndefined(): string | undefined {
  try {
    return cspNonce()
  } catch {
    return undefined
  }
}

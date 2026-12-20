import { existsSync, statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { Exception } from '@amphion/core'
import type { PageObject, SsrResult } from './config.ts'

/** Server-side rendering failed; the page renders in the browser instead. */
export class SsrException extends Exception {
  static override code: string | undefined = 'E_INERTIA_SSR'
  static override help: string | undefined =
    'Check the page component for browser-only code (window, document) outside effects, and rebuild with `vite build --ssr`.'
}

/** Renders a page to HTML, or `undefined` when SSR is off or unavailable. */
export interface SsrRenderer {
  render(page: PageObject): Promise<SsrResult | undefined>
}

type RenderFunction = (page: PageObject) => SsrResult | Promise<SsrResult>

/**
 * Renders in this process: imports the SSR bundle (`bootstrap/ssr/ssr.js`) once and calls its
 * default export. Laravel needs a separate Node server because PHP cannot run React; Amphion is
 * Node, so there is no extra process and no HTTP hop. A missing bundle means "no SSR".
 */
export class InProcessSsr implements SsrRenderer {
  readonly #bundle: string
  readonly #watch: boolean
  #loaded: { mtime: number; render: RenderFunction } | undefined

  constructor(bundle: string, watch: boolean) {
    this.#bundle = bundle
    this.#watch = watch
  }

  async render(page: PageObject): Promise<SsrResult | undefined> {
    const render = await this.#load()
    if (render === undefined) return undefined
    const result = await render(page)
    if (typeof result?.body !== 'string' || !Array.isArray(result.head)) {
      throw new SsrException(
        `${this.#bundle} must default-export (page) => ({ head: string[], body: string }), as createInertiaApp() with render: renderToString returns.`,
      )
    }
    return result
  }

  async #load(): Promise<RenderFunction | undefined> {
    if (this.#loaded !== undefined && !this.#watch) return this.#loaded.render
    if (!existsSync(this.#bundle)) return undefined
    const mtime = statSync(this.#bundle).mtimeMs
    if (this.#loaded?.mtime === mtime) return this.#loaded.render
    // A new build gets a new URL, so Node imports it again instead of using its module cache.
    const url = pathToFileURL(this.#bundle)
    if (this.#watch) url.searchParams.set('v', String(mtime))
    const module = (await import(url.href)) as { default?: unknown; render?: unknown }
    const render = module.default ?? module.render
    if (typeof render !== 'function') {
      throw new SsrException(`${this.#bundle} does not export a render function.`)
    }
    this.#loaded = { mtime, render: render as RenderFunction }
    return this.#loaded.render
  }
}

/**
 * Sends the page to a separate Inertia SSR server (`POST <url>/render`), Laravel's way, for
 * isolation or to scale rendering apart from the app.
 */
export class HttpSsr implements SsrRenderer {
  readonly #url: string
  readonly #timeout: number

  constructor(url: string, timeout: number) {
    this.#url = url.replace(/\/+$/, '')
    this.#timeout = timeout
  }

  async render(page: PageObject): Promise<SsrResult | undefined> {
    const response = await fetch(`${this.#url}/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(page),
      signal: AbortSignal.timeout(this.#timeout),
    })
    if (!response.ok) {
      const detail = (await response.json().catch(() => ({}))) as { error?: string; hint?: string }
      throw new SsrException(
        `The SSR server answered ${response.status}${detail.error ? `: ${detail.error}` : ''}.`,
        detail.hint ? { help: detail.hint } : {},
      )
    }
    const result = (await response.json()) as SsrResult
    if (typeof result.body !== 'string' || !Array.isArray(result.head)) {
      throw new SsrException('The SSR server answered without { head, body }.')
    }
    return result
  }
}

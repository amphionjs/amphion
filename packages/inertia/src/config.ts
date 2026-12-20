/** `config/inertia.ts`, all optional. */
export interface InertiaConfig {
  /** Server-side rendering. */
  ssr?: {
    /** Default: `true`. Pages still render in the browser while Vite's dev server runs. */
    enabled?: boolean
    /**
     * The SSR bundle, imported and called in the server's own process (no separate server).
     * Default: `bootstrap/ssr/ssr.js` (what `vite build --ssr` writes).
     */
    bundle?: string
    /**
     * Send pages to a separate Inertia SSR server instead (`lyre inertia:start-ssr`), such as
     * `http://127.0.0.1:13714`. When it fails, the page renders in the browser.
     */
    url?: string
    /** How long to wait for the separate server. Default: 5000 ms. */
    timeout?: number
  }
  /** Encrypt every page in the browser's history (`encryptHistory` in the page object). */
  history?: { encrypt?: boolean }
  /** The root view, under `resources/views/`. Default: `app` (`resources/views/app.ts`). */
  rootView?: string
}

/** The page object Inertia's client reads (protocol v3). */
export interface PageObject {
  component: string
  props: Record<string, unknown>
  url: string
  version: string
  encryptHistory?: true
  clearHistory?: true
  mergeProps?: string[]
  prependProps?: string[]
  deepMergeProps?: string[]
  matchPropsOn?: string[]
  deferredProps?: Record<string, string[]>
  onceProps?: Record<string, { prop: string; expiresAt: number | null }>
  sharedProps?: string[]
}

/** What server-side rendering returns: the head elements and the body (script + root div). */
export interface SsrResult {
  head: string[]
  body: string
}

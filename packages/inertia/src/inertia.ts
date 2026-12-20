import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { type Application, Exception } from '@amphion/core'
import {
  ExceptionHandler,
  type HttpContext,
  html,
  type Responsable,
  raw,
  type SafeHtml,
} from '@amphion/http'
import { sessionOf } from '@amphion/session'
import { Vite } from '@amphion/vite'
import type { InertiaConfig, PageObject, SsrResult } from './config.ts'
import { type InertiaProp, isInertiaProp } from './props.ts'
import { HttpSsr, InProcessSsr, type SsrRenderer } from './ssr.ts'

/** The root view is missing or does not export a function. */
export class RootViewException extends Exception {
  static override code: string | undefined = 'E_INERTIA_ROOT_VIEW'
  static override help: string | undefined =
    'Create resources/views/app.ts: its default export gets { head, body } and returns the whole document, built with html`…`.'
}

/** What the root view receives. */
export interface RootViewData {
  /** The request. */
  ctx: HttpContext
  /** The page object. */
  page: PageObject
  /** The server-rendered head elements (title, meta), or nothing without SSR. */
  head: SafeHtml
  /** The page: the page object's script and the root `<div id="app">`, server-rendered or empty. */
  body: SafeHtml
  /** Values passed with `withViewData()`. */
  [key: string]: unknown
}

/**
 * The document around every page, like Laravel's `resources/views/app.blade.php`. It is a plain
 * `.ts` module (server code never imports `.tsx`):
 *
 * ```ts
 * // resources/views/app.ts
 * import { html } from '@amphion/http'
 * import type { RootViewData } from '@amphion/inertia'
 *
 * export default ({ ctx, head, body }: RootViewData) => html`<!doctype html>
 * <html lang="en"><head>${head}${vite.tags('resources/js/app.tsx')}</head><body>${body}</body></html>`
 * ```
 */
export type RootView = (data: RootViewData) => SafeHtml | string | Promise<SafeHtml | string>

const LIST = /\s*,\s*/

function headerList(ctx: HttpContext, name: string): string[] {
  const value = ctx.request.header(name)
  return value === undefined || value === '' ? [] : value.split(LIST).filter((item) => item !== '')
}

/**
 * The Inertia service: config, the root view and server-side rendering. One per app; the
 * per-request part (shared props, the version) is {@link InertiaRequest}, at `ctx.inertia`.
 */
export class InertiaManager {
  readonly app: Application
  readonly config: InertiaConfig
  readonly #ssr: SsrRenderer | undefined
  readonly #views = new Map<string, Promise<RootView>>()

  constructor(app: Application, config: InertiaConfig = {}) {
    this.app = app
    this.config = config
    const ssr = config.ssr ?? {}
    this.#ssr =
      ssr.enabled === false
        ? undefined
        : ssr.url !== undefined
          ? new HttpSsr(ssr.url, ssr.timeout ?? 5000)
          : new InProcessSsr(
              app.makePath(ssr.bundle ?? 'bootstrap/ssr/ssr.js'),
              !app.isProduction(),
            )
  }

  /** The asset version: a hash of Vite's manifest, or `''` without a build. */
  defaultVersion(): string {
    if (!this.app.bound(Vite)) return ''
    return this.app.make(Vite).manifestHash() ?? ''
  }

  /** Renders the page on the server, or `undefined` (off, in development, or after an error). */
  async renderSsr(page: PageObject, ctx: HttpContext): Promise<SsrResult | undefined> {
    if (this.#ssr === undefined) return undefined
    // While Vite's dev server runs, pages render in the browser, as in Laravel.
    if (this.app.bound(Vite) && this.app.make(Vite).isRunningHot()) return undefined
    try {
      return await this.#ssr.render(page)
    } catch (error) {
      // A failed render is not fatal: the page renders in the browser.
      if (this.app.bound(ExceptionHandler)) this.app.make(ExceptionHandler).report(error, ctx)
      return undefined
    }
  }

  /** The root view module `resources/views/<name>.ts`, loaded once. */
  rootView(name: string): Promise<RootView> {
    let view = this.#views.get(name)
    if (view === undefined) {
      view = this.#loadView(name)
      this.#views.set(name, view)
      view.catch(() => this.#views.delete(name))
    }
    return view
  }

  async #loadView(name: string): Promise<RootView> {
    if (!/^[\w-]+(?:\/[\w-]+)*$/.test(name)) {
      throw new RootViewException(`"${name}" is not a root view name.`)
    }
    for (const extension of ['.ts', '.js']) {
      const file = this.app.resourcesPath('views', name + extension)
      if (!existsSync(file)) continue
      const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
      if (typeof module.default !== 'function') {
        throw new RootViewException(
          `resources/views/${name}${extension} does not default-export a function.`,
        )
      }
      return module.default as RootView
    }
    throw new RootViewException(`The root view resources/views/${name}.ts does not exist.`)
  }
}

/**
 * The Inertia state of one request, at `ctx.inertia`: shared props, the asset version and the
 * root view, which `HandleInertiaRequests` sets, and the history flags.
 */
export class InertiaRequest {
  readonly #ctx: HttpContext
  readonly #manager: InertiaManager
  #shared: Record<string, unknown> = {}
  #version: string | (() => string) | undefined
  #rootView: string | undefined
  #encrypt: boolean | undefined
  #clear = false

  constructor(ctx: HttpContext, manager: InertiaManager) {
    this.#ctx = ctx
    this.#manager = manager
  }

  /** True when the request came from Inertia's client (`X-Inertia`). */
  isInertia(): boolean {
    return this.#ctx.request.header('x-inertia') === 'true'
  }

  /** Shares props with every page of this request: `share('auth', { user })` or an object. */
  share(key: string | Record<string, unknown>, value?: unknown): this {
    if (typeof key === 'string') this.#shared[key] = value
    else Object.assign(this.#shared, key)
    return this
  }

  /** The shared props, or one of them. */
  getShared(): Record<string, unknown>
  getShared(key: string): unknown
  getShared(key?: string): unknown {
    return key === undefined ? { ...this.#shared } : this.#shared[key]
  }

  /** Forgets the shared props. */
  flushShared(): this {
    this.#shared = {}
    return this
  }

  /** Sets the asset version (a string, or a function called when a page is built). */
  setVersion(version: string | (() => string)): this {
    this.#version = version
    return this
  }

  /** The asset version: the one set here, else the hash of Vite's manifest. */
  getVersion(): string {
    const version = this.#version
    if (version === undefined) return this.#manager.defaultVersion()
    return typeof version === 'function' ? version() : version
  }

  /** Sets the root view for this request's pages (`resources/views/<name>.ts`). */
  setRootView(name: string): this {
    this.#rootView = name
    return this
  }

  /** The root view's name. */
  getRootView(): string {
    return this.#rootView ?? this.#manager.config.rootView ?? 'app'
  }

  /** Encrypts this request's page in the browser's history (or not, with `false`). */
  encryptHistory(encrypt = true): this {
    this.#encrypt = encrypt
    return this
  }

  /** True when the page is encrypted in history: set here, else `history.encrypt` in config. */
  historyEncrypted(): boolean {
    return this.#encrypt ?? this.#manager.config.history?.encrypt ?? false
  }

  /**
   * Clears the browser's encrypted history (after logout). Kept in the session for the next page,
   * so it works before a redirect.
   */
  clearHistory(): this {
    this.#clear = true
    sessionOf(this.#ctx)?.flash(CLEAR_HISTORY, true)
    return this
  }

  /** True when this page clears the history (and consumes the session flag). */
  takeClearHistory(): boolean {
    const session = sessionOf(this.#ctx)
    const flagged = session?.get(CLEAR_HISTORY) === true
    if (flagged) session?.forget(CLEAR_HISTORY)
    return this.#clear || flagged
  }

  /** A page response: `ctx.inertia.render('Users/Index', { users })`. */
  render<P extends Record<string, unknown>>(
    component: string,
    props: P = {} as P,
  ): InertiaResponse<P> {
    return new InertiaResponse(component, props)
  }

  /**
   * A visit to a URL outside the app (or that needs a full page load): `409` with
   * `X-Inertia-Location` for Inertia's client, a normal redirect for other requests.
   */
  location(url: string): Responsable {
    return location(url)
  }
}

const CLEAR_HISTORY = '_inertia.clear_history'

/** A full page visit to `url`: Laravel's `Inertia::location()`. */
export function location(url: string): Responsable {
  return {
    toResponse(ctx: HttpContext) {
      if (ctx.request.header('x-inertia') === 'true') {
        return ctx.response.status(409).header('x-inertia-location', url).send(undefined)
      }
      // Like Laravel's Inertia::location(): the URL may be another site (a payment page).
      return ctx.response.redirect().away(url)
    },
  }
}

/** What a request asks for, read from Inertia's headers. */
interface Visit {
  inertia: boolean
  partial: boolean
  only: string[]
  except: string[]
  reset: Set<string>
  exceptOnce: Set<string>
}

/**
 * An Inertia page, returned from a route: `return inertia('Users/Index', { users })`. The page
 * object is built when it is sent, so partial reloads resolve only the props they ask for.
 *
 * `P` is the props object; pages read it with `InferPageProps`.
 */
export class InertiaResponse<P extends Record<string, unknown> = Record<string, unknown>>
  implements Responsable
{
  readonly component: string
  readonly props: P
  #viewData: Record<string, unknown> = {}
  #encrypt: boolean | undefined
  #rootView: string | undefined

  constructor(component: string, props: P) {
    this.component = component
    // A copy: with() must never write into an object the route may reuse for other requests.
    this.props = { ...props }
  }

  /** Adds a prop. */
  with<K extends string, V>(key: K, value: V): InertiaResponse<P & Record<K, V>> {
    ;(this.props as Record<string, unknown>)[key] = value
    return this as unknown as InertiaResponse<P & Record<K, V>>
  }

  /** Values for the root view only (never sent to the page). */
  withViewData(data: Record<string, unknown>): this {
    Object.assign(this.#viewData, data)
    return this
  }

  /** Uses another root view for this page. */
  rootView(name: string): this {
    this.#rootView = name
    return this
  }

  /** Encrypts this page in the browser's history. */
  encryptHistory(encrypt = true): this {
    this.#encrypt = encrypt
    return this
  }

  async toResponse(ctx: HttpContext): Promise<void> {
    const state = (ctx as HttpContext & { inertia: InertiaRequest }).inertia
    const manager = ctx.container.make(InertiaManager)
    const page = await this.toPage(ctx, state)
    const response = ctx.response
    response.appendHeader('vary', 'X-Inertia')
    if (state.isInertia()) {
      response.header('x-inertia', 'true').json(page)
      return
    }
    const ssr = await manager.renderSsr(page, ctx)
    const view = await manager.rootView(this.#rootView ?? state.getRootView())
    const result = await view({
      ...this.#viewData,
      ctx,
      page,
      head: raw(ssr?.head.join('\n') ?? ''),
      body: ssr === undefined ? pageBody(page) : raw(ssr.body),
    })
    response.send(typeof result === 'string' ? result : result.value)
  }

  /** Builds the page object for this request. */
  async toPage(ctx: HttpContext, state: InertiaRequest): Promise<PageObject> {
    const request = ctx.request
    const inertia = state.isInertia()
    const visit: Visit = {
      inertia,
      partial: inertia && request.header('x-inertia-partial-component') === this.component,
      only: headerList(ctx, 'x-inertia-partial-data'),
      except: headerList(ctx, 'x-inertia-partial-except'),
      reset: new Set(headerList(ctx, 'x-inertia-reset')),
      exceptOnce: new Set(headerList(ctx, 'x-inertia-except-once-props')),
    }
    const shared = state.getShared()
    const all: Record<string, unknown> = { ...shared, ...this.props }
    const page: PageObject = {
      component: this.component,
      props: {},
      url: request.raw.url ?? '/',
      version: state.getVersion(),
    }
    await resolveProps(all, visit, page)
    if (!('errors' in page.props) && !visit.partial) page.props.errors = {}
    if (this.#encrypt ?? state.historyEncrypted()) page.encryptHistory = true
    if (state.takeClearHistory()) page.clearHistory = true
    const sharedKeys = Object.keys(shared)
    if (sharedKeys.length > 0) page.sharedProps = sharedKeys
    return page
  }
}

/** The default page markup: the page object in a JSON script, then the root element. */
export function pageBody(page: PageObject, id = 'app'): SafeHtml {
  // Not HTML-escaped (a script's text is not decoded); `<` is escaped so `</script>` cannot
  // end the element early.
  const json = JSON.stringify(page).replace(/</g, '\\u003c')
  return html`<script data-page="${id}" type="application/json">${raw(json)}</script><div id="${id}"></div>`
}

async function resolveProps(
  all: Record<string, unknown>,
  visit: Visit,
  page: PageObject,
): Promise<void> {
  const only = new Set(visit.only.map((path) => path.split('.')[0] as string))
  const except = new Set(visit.except.filter((path) => !path.includes('.')))
  const add = (
    list: 'mergeProps' | 'prependProps' | 'deepMergeProps' | 'matchPropsOn',
    key: string,
  ) => {
    page[list] ??= []
    page[list].push(key)
  }

  for (const [key, value] of Object.entries(all)) {
    const prop = isInertiaProp(value) ? value : undefined
    const onceKey = prop?.onceOptions?.key ?? key

    if (visit.partial) {
      const selected = (only.size === 0 || only.has(key)) && !except.has(key)
      if (!prop?.always && !selected) continue
    } else {
      if (prop?.optional) continue
      if (prop?.deferGroup !== undefined) {
        page.deferredProps ??= {}
        page.deferredProps[prop.deferGroup] ??= []
        page.deferredProps[prop.deferGroup]?.push(key)
        continue
      }
      if (prop?.onceOptions !== undefined && visit.exceptOnce.has(onceKey)) {
        page.onceProps ??= {}
        page.onceProps[onceKey] = { prop: key, expiresAt: expiresAt(prop) }
        continue
      }
    }

    let resolved = await resolveDeep(prop === undefined ? value : prop.value)
    if (visit.partial) resolved = pickPaths(key, resolved, visit.only, visit.except)
    page.props[key] = resolved

    if (prop?.mergeStrategy !== undefined && !visit.reset.has(key)) {
      add(
        prop.mergeStrategy === 'append'
          ? 'mergeProps'
          : prop.mergeStrategy === 'prepend'
            ? 'prependProps'
            : 'deepMergeProps',
        key,
      )
      for (const field of prop.matchKeys) add('matchPropsOn', `${key}.${field}`)
    }
    if (prop?.onceOptions !== undefined) {
      page.onceProps ??= {}
      page.onceProps[onceKey] = { prop: key, expiresAt: expiresAt(prop) }
    }
  }
}

function expiresAt(prop: InertiaProp<unknown, boolean>): number | null {
  const value = prop.onceOptions?.expiresAt
  if (value === undefined) return null
  return value instanceof Date ? value.getTime() : Date.now() + value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Calls functions and awaits promises, inside plain objects and lists too (as Laravel does). */
async function resolveDeep(value: unknown, depth = 0): Promise<unknown> {
  if (depth > 32) return value
  let current = value
  if (typeof current === 'function') current = await (current as () => unknown)()
  current = await current
  if (isInertiaProp(current)) return resolveDeep(current.value, depth + 1)
  if (Array.isArray(current))
    return Promise.all(current.map((item) => resolveDeep(item, depth + 1)))
  if (isPlainObject(current)) {
    const entries = await Promise.all(
      Object.entries(current).map(
        async ([key, item]) => [key, await resolveDeep(item, depth + 1)] as const,
      ),
    )
    return Object.fromEntries(entries)
  }
  return current
}

/** Applies nested `only` / `except` paths (`auth.user`) to a resolved prop. */
function pickPaths(
  key: string,
  value: unknown,
  only: readonly string[],
  except: readonly string[],
): unknown {
  const prefix = `${key}.`
  const nestedOnly = only
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
  const nestedExcept = except
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
  let result = value
  if (nestedOnly.length > 0 && !only.includes(key) && isPlainObject(result)) {
    const picked: Record<string, unknown> = {}
    for (const path of nestedOnly) {
      const [head, ...rest] = path.split('.') as [string, ...string[]]
      if (!Object.hasOwn(result, head)) continue
      picked[head] =
        rest.length === 0
          ? result[head]
          : pickPaths(
              head,
              result[head],
              [rest.length > 0 ? `${head}.${rest.join('.')}` : head],
              [],
            )
    }
    result = picked
  }
  if (nestedExcept.length > 0 && isPlainObject(result)) {
    const copy: Record<string, unknown> = { ...result }
    for (const path of nestedExcept) {
      const [head, ...rest] = path.split('.') as [string, ...string[]]
      if (rest.length === 0) delete copy[head]
      else copy[head] = pickPaths(head, copy[head], [], [`${head}.${rest.join('.')}`])
    }
    result = copy
  }
  return result
}

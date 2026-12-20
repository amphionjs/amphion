import type { ResolvedHttpConfig } from '../../config.ts'
import type { HttpContext } from '../../context.ts'
import type { NextFn } from '../middleware.ts'

const HEADERS = {
  frameOptions: 'x-frame-options',
  contentTypeOptions: 'x-content-type-options',
  referrerPolicy: 'referrer-policy',
  crossOriginOpenerPolicy: 'cross-origin-opener-policy',
  crossOriginResourcePolicy: 'cross-origin-resource-policy',
} as const

/** Sources to add to a policy's directives, such as `{ 'connect-src': ['ws://localhost:5173'] }`. */
export type CspSources = Readonly<Record<string, readonly string[]>>

/**
 * Adds sources to the Content Security Policy of one response. `@amphion/vite` uses one to allow
 * its development server. It runs after the route, for every response that gets the default
 * policy; return `undefined` to add nothing.
 */
export type CspContributor = (ctx: HttpContext) => CspSources | undefined

/** The directives a nonce is added to (and their `-elem` forms, when the policy has them). */
const NONCE_DIRECTIVES = ['script-src', 'style-src'] as const

/**
 * Where a missing fetch directive takes its sources from (CSP Level 3, §6.8.3). Directives not
 * listed (`form-action`, `frame-ancestors`, `base-uri`…) never fall back: missing, they allow
 * everything, so nothing is added to them.
 */
const FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  'script-src-elem': ['script-src', 'default-src'],
  'script-src-attr': ['script-src', 'default-src'],
  'style-src-elem': ['style-src', 'default-src'],
  'style-src-attr': ['style-src', 'default-src'],
  'worker-src': ['child-src', 'script-src', 'default-src'],
  'frame-src': ['child-src', 'default-src'],
  'child-src': ['default-src'],
  'connect-src': ['default-src'],
  'font-src': ['default-src'],
  'img-src': ['default-src'],
  'manifest-src': ['default-src'],
  'media-src': ['default-src'],
  'object-src': ['default-src'],
  'script-src': ['default-src'],
  'style-src': ['default-src'],
}

/**
 * Adds security headers to every response: a Content Security Policy, `X-Frame-Options`,
 * `X-Content-Type-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`,
 * `Cross-Origin-Resource-Policy`, and HSTS on HTTPS requests in production. Values come from
 * `headers` in `config/http.ts`; a header the route already set is kept. It runs as global
 * middleware; remove it with `middleware.remove(SecurityHeaders)`.
 *
 * **Nonces.** When the response used `response.cspNonce()` (the `cspNonce()` helper, the Vite
 * tags or Inertia's root view do), the policy gets `'nonce-…'` in `script-src` and `style-src`.
 * A directive the policy leaves out is created from `default-src` first, so the nonce adds to
 * what was allowed instead of replacing it.
 */
export class SecurityHeaders {
  readonly #headers: readonly (readonly [string, string])[]
  readonly #policy: string | false
  readonly #directives: ReadonlyMap<string, readonly string[]>
  readonly #hsts: string | false
  readonly #production: boolean
  readonly #contributors: CspContributor[] = []

  constructor(config: ResolvedHttpConfig['headers'], production: boolean) {
    this.#headers = Object.entries(HEADERS).flatMap(([key, header]) => {
      const value = config[key as keyof typeof HEADERS]
      return value === false ? [] : [[header, value] as const]
    })
    this.#policy = config.contentSecurityPolicy
    this.#directives = this.#policy === false ? new Map() : parsePolicy(this.#policy)
    this.#hsts = config.strictTransportSecurity
    this.#production = production
  }

  /** Adds sources to the policy of each response. */
  contribute(contributor: CspContributor): this {
    this.#contributors.push(contributor)
    return this
  }

  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    await next()
    const { request, response } = ctx
    if (this.#policy !== false && !response.hasHeader('content-security-policy')) {
      response.header('content-security-policy', this.policyFor(ctx))
    }
    for (const [name, value] of this.#headers) {
      if (!response.hasHeader(name)) response.header(name, value)
    }
    if (
      this.#hsts !== false &&
      this.#production &&
      request.secure() &&
      !response.hasHeader('strict-transport-security')
    ) {
      response.header('strict-transport-security', this.#hsts)
    }
  }

  /** The policy for this response: the configured one plus its nonce and contributed sources. */
  policyFor(ctx: HttpContext): string {
    if (this.#policy === false) return ''
    const nonce = ctx.response.usedCspNonce()
    const extra = this.#contributors.flatMap((contributor) => {
      const sources = contributor(ctx)
      return sources === undefined ? [] : Object.entries(sources)
    })
    if (nonce === undefined && extra.length === 0) return this.#policy

    const directives = new Map(this.#directives)
    /** The sources that apply to a directive: its own, or those it falls back to. */
    const effective = (name: string): readonly string[] | undefined =>
      directives.get(name) ??
      (FALLBACKS[name] ?? [])
        .map((other) => directives.get(other))
        .find((value) => value !== undefined)
    const add = (name: string, sources: readonly string[]) => {
      const current = effective(name)
      // Nothing applies (no fallback either): everything is allowed already.
      if (current === undefined) return
      const kept = current.filter((source) => source !== "'none'")
      directives.set(name, [...kept, ...sources.filter((source) => !kept.includes(source))])
    }
    // Sources for script-src / style-src also go to their -elem forms, which win for elements.
    const addWithElem = (name: string, sources: readonly string[]) => {
      add(name, sources)
      if ((name === 'script-src' || name === 'style-src') && directives.has(`${name}-elem`)) {
        add(`${name}-elem`, sources)
      }
    }
    for (const [name, sources] of extra) addWithElem(name.toLowerCase(), sources.map(cleanSource))
    if (nonce !== undefined) {
      const source = `'nonce-${nonce}'`
      for (const base of NONCE_DIRECTIVES) {
        for (const name of [base, `${base}-elem`]) {
          if (name !== base && !directives.has(name)) continue
          // A policy that allows inline code without nonces or hashes keeps doing so: browsers
          // ignore 'unsafe-inline' as soon as a directive has a nonce.
          if (allowsAnyInline(effective(name))) continue
          add(name, [source])
        }
      }
    }
    return [...directives].map(([name, sources]) => [name, ...sources].join(' ')).join('; ')
  }
}

/** `default-src 'self'; img-src data:` → a map of directive → sources. */
function parsePolicy(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>()
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name === undefined || name === '') continue
    const key = name.toLowerCase()
    // The first occurrence of a directive wins (CSP ignores repeats).
    if (!directives.has(key)) directives.set(key, sources)
  }
  return directives
}

/** True for sources with `'unsafe-inline'` and no nonce or hash (inline code of any kind runs). */
function allowsAnyInline(sources: readonly string[] | undefined): boolean {
  if (sources === undefined || !sources.includes("'unsafe-inline'")) return false
  return !sources.some((source) => /^'(?:nonce|sha256|sha384|sha512)-/i.test(source))
}

/** A contributed source must not end the directive or the header. */
function cleanSource(source: string): string {
  return source.replace(/[;,\s]/g, '')
}

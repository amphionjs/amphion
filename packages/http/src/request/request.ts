import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'
import type { TLSSocket } from 'node:tls'
import { Arr } from '@amphion/core'
import { parseCookie } from 'cookie'
import Negotiator from 'negotiator'
import type { ResolvedHttpConfig } from '../config.ts'
import type { HttpContext } from '../context.ts'
import { type SignatureCheckOptions, UrlGenerator } from '../routing/url-generator.ts'
import { cookiePurpose, encrypterFrom } from '../support/encryption.ts'
import { forwardedChain, normalizeAddress, type TrustFunction } from '../support/proxy.ts'
import { type ParsedBody, parseBody, parseQuery, type UploadedFiles } from './body-parser.ts'
import { cleanInput } from './clean-input.ts'
import { UploadedFile } from './uploaded-file.ts'

const SPOOFABLE = new Set(['PUT', 'PATCH', 'DELETE'])
const TRUE_VALUES = new Set(['1', 'true', 'on', 'yes'])
const EMPTY_BODY: ParsedBody = Object.freeze({ body: {}, files: {}, raw: undefined }) as ParsedBody

/**
 * The incoming request, like Laravel's `Illuminate\Http\Request`. It wraps Node's
 * `IncomingMessage` (available as {@link raw}) and parses the query string and body lazily.
 *
 * The router reads the body after a route matches and before the route's middleware runs, so
 * `input()` and friends are synchronous, and requests that end in a 404 never read a body.
 */
export class Request {
  /** Node's request. */
  readonly raw: IncomingMessage
  readonly #ctx: HttpContext
  readonly #config: ResolvedHttpConfig
  readonly #trust: TrustFunction
  #pathname: string | undefined
  #search = ''
  #query: Record<string, unknown> | undefined
  #parsed: ParsedBody | undefined
  #input: Record<string, unknown> | undefined
  #chain: string[] | undefined
  #negotiator: Negotiator | undefined
  #types: string[] | undefined
  #cookies: Record<string, string | undefined> | undefined
  readonly #decrypted = new Map<string, { value: unknown } | undefined>()
  readonly #tmpFiles: string[] = []

  constructor(
    raw: IncomingMessage,
    ctx: HttpContext,
    config: ResolvedHttpConfig,
    trust: TrustFunction,
  ) {
    this.raw = raw
    this.#ctx = ctx
    this.#config = config
    this.#trust = trust
  }

  // Method and URL ---------------------------------------------------------------------------

  /**
   * The HTTP method, upper-case. A `POST` form can stand in for `PUT`, `PATCH` or `DELETE` with a
   * `_method` field or an `X-HTTP-Method-Override` header, as in Laravel.
   */
  method(): string {
    const method = this.raw.method ?? 'GET'
    if (method !== 'POST') return method
    const override = this.raw.headers['x-http-method-override'] ?? this.#field('_method')
    if (typeof override === 'string' && SPOOFABLE.has(override.toUpperCase())) {
      return override.toUpperCase()
    }
    return method
  }

  /** True when the method is `method` (case-insensitive). */
  isMethod(method: string): boolean {
    return this.method() === method.toUpperCase()
  }

  /** The URL path with its leading slash, still percent-encoded: `/posts/1`. */
  pathname(): string {
    if (this.#pathname === undefined) {
      const url = this.raw.url ?? '/'
      const mark = url.indexOf('?')
      this.#pathname = mark === -1 ? url : url.slice(0, mark)
      this.#search = mark === -1 ? '' : url.slice(mark + 1)
    }
    return this.#pathname
  }

  /** The decoded path without its leading slash, or `/` for the root: Laravel's `path()`. */
  path(): string {
    const pathname = this.pathname().replace(/^\/+|\/+$/g, '')
    if (pathname === '') return '/'
    try {
      return decodeURIComponent(pathname)
    } catch {
      return pathname
    }
  }

  /** The query string without the `?`, or `''`. */
  queryString(): string {
    this.pathname()
    return this.#search
  }

  /** `https` or `http`. Behind a trusted proxy, from `X-Forwarded-Proto`. */
  scheme(): string {
    return this.secure() ? 'https' : 'http'
  }

  /** True for HTTPS requests. Behind a trusted proxy, from `X-Forwarded-Proto`. */
  secure(): boolean {
    if (this.#trustsSocket()) {
      const proto = first(this.raw.headers['x-forwarded-proto'])
      if (proto) return proto.toLowerCase() === 'https'
    }
    return (this.raw.socket as TLSSocket).encrypted === true
  }

  /** The host and port the client asked for. Behind a trusted proxy, from `X-Forwarded-Host`. */
  httpHost(): string {
    const forwarded = this.#trustsSocket() ? first(this.raw.headers['x-forwarded-host']) : undefined
    return forwarded || this.raw.headers.host || 'localhost'
  }

  /** The host name without the port. */
  host(): string {
    const host = this.httpHost()
    if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1)
    const colon = host.indexOf(':')
    return colon === -1 ? host : host.slice(0, colon)
  }

  /** `scheme://host[:port]`, the root of every URL the app makes for this request. */
  root(): string {
    return `${this.scheme()}://${this.httpHost()}`
  }

  /** The URL without the query string. */
  url(): string {
    return this.root() + this.pathname()
  }

  /** The URL with the query string. */
  fullUrl(): string {
    const query = this.queryString()
    return query === '' ? this.url() : `${this.url()}?${query}`
  }

  /** True when the path matches one of the patterns, where `*` matches anything: `admin/*`. */
  is(...patterns: string[]): boolean {
    const path = this.path()
    return patterns.some((pattern) => matchesPattern(pattern.replace(/^\/+/, '') || '/', path))
  }

  /**
   * True when the URL carries a valid, unexpired signature (see `url().signedRoute()`), like
   * Laravel's `$request->hasValidSignature()`.
   */
  hasValidSignature(options?: SignatureCheckOptions): boolean {
    return this.#ctx.container.make(UrlGenerator).hasValidSignature(this, options)
  }

  /** True when the matched route's name matches one of the patterns: `posts.*`. */
  routeIs(...patterns: string[]): boolean {
    const name = this.#ctx.route?.getName()
    return name !== undefined && patterns.some((pattern) => matchesPattern(pattern, name))
  }

  // Input ------------------------------------------------------------------------------------

  /** The query string, parsed with nested fields (`filter[status]=open`), or one value of it. */
  query(): Record<string, unknown>
  query(key: string, fallback?: unknown): unknown
  query(key?: string, fallback?: unknown): unknown {
    if (this.#query === undefined) {
      this.#query = cleanInput(
        parseQuery(this.queryString(), this.#config.body),
        this.#config.input,
      ) as Record<string, unknown>
    }
    return key === undefined ? this.#query : Arr.get(this.#query, key, fallback)
  }

  /**
   * Input from the query string and the body (the body wins), or one value by dot path:
   * `input('user.address.city', 'unknown')`.
   */
  input(): Record<string, unknown>
  input(key: string, fallback?: unknown): unknown
  input(key?: string, fallback?: unknown): unknown {
    if (this.#input === undefined) {
      const body = this.body()
      this.#input =
        body !== null && typeof body === 'object'
          ? { ...this.query(), ...(body as object) }
          : { ...this.query() }
    }
    return key === undefined ? this.#input : Arr.get(this.#input, key, fallback)
  }

  /** Every input value and every uploaded file, like Laravel's `all()`. */
  all(): Record<string, unknown> {
    return { ...this.input(), ...this.files() }
  }

  /** Only the given keys of {@link all}. Dot paths keep their nesting. */
  only(...keys: (string | readonly string[])[]): Record<string, unknown> {
    const all = this.all()
    const result: Record<string, unknown> = {}
    for (const key of keys.flat()) {
      if (Arr.has(all, key)) Arr.set(result, key, Arr.get(all, key))
    }
    return result
  }

  /** {@link all} without the given top-level keys. */
  except(...keys: (string | readonly string[])[]): Record<string, unknown> {
    const result = this.all()
    for (const key of keys.flat()) delete result[key]
    return result
  }

  /** True when every key is present, even if empty. */
  has(...keys: (string | readonly string[])[]): boolean {
    const all = this.all()
    return keys.flat().every((key) => Arr.has(all, key))
  }

  /** True when any of the keys is present. */
  hasAny(...keys: (string | readonly string[])[]): boolean {
    const all = this.all()
    return keys.flat().some((key) => Arr.has(all, key))
  }

  /** True when every key is present and not an empty string, `null` or an empty list. */
  filled(...keys: (string | readonly string[])[]): boolean {
    const all = this.all()
    return keys.flat().every((key) => !isEmpty(Arr.get(all, key)))
  }

  /** True when none of the keys is present. */
  missing(...keys: (string | readonly string[])[]): boolean {
    return !this.hasAny(...keys)
  }

  /** An input value as a boolean: `'1'`, `'true'`, `'on'` and `'yes'` are true. */
  boolean(key: string, fallback = false): boolean {
    const value = this.input(key)
    if (value === undefined || value === null) return fallback
    if (typeof value === 'boolean') return value
    return TRUE_VALUES.has(String(value).toLowerCase())
  }

  /** An input value as an integer, or `fallback` when it is not one. */
  integer(key: string, fallback = 0): number {
    const value = Number.parseInt(String(this.input(key) ?? ''), 10)
    return Number.isNaN(value) ? fallback : value
  }

  /** The parsed body: an object for forms and JSON objects, any JSON value, or text. */
  body(): unknown {
    return (this.#parsed ?? EMPTY_BODY).body
  }

  /** The raw text of a JSON or text body, for checking webhook signatures. */
  getContent(): string | undefined {
    return this.#parsed?.raw
  }

  /** Node's request stream, for routes that use `.withoutBodyParsing()`. */
  stream(): IncomingMessage {
    return this.raw
  }

  // Files ------------------------------------------------------------------------------------

  /** Every uploaded file, by field. */
  files(): UploadedFiles {
    return (this.#parsed ?? EMPTY_BODY).files
  }

  /** The uploaded file (or list of files for `photos[]`) in a field, by dot path. */
  file(key: string): UploadedFile | UploadedFile[] | undefined {
    const value = Arr.get(this.files(), key)
    if (Array.isArray(value)) return value as UploadedFile[]
    return value instanceof UploadedFile ? value : undefined
  }

  /** True when the field holds at least one uploaded file. */
  hasFile(key: string): boolean {
    const value = this.file(key)
    return Array.isArray(value) ? value.length > 0 : value !== undefined
  }

  // Headers ----------------------------------------------------------------------------------

  /** One header (case-insensitive). Repeated headers are joined with `, `. */
  header(name: string, fallback?: string): string | undefined {
    const value = this.raw.headers[name.toLowerCase()]
    if (value === undefined) return fallback
    return Array.isArray(value) ? value.join(', ') : value
  }

  /** Every header, with lower-case names. */
  headers(): IncomingHttpHeaders {
    return this.raw.headers
  }

  /** True when the header is present. */
  hasHeader(name: string): boolean {
    return this.raw.headers[name.toLowerCase()] !== undefined
  }

  /** The token from an `Authorization: Bearer <token>` header. */
  bearerToken(): string | undefined {
    const header = this.raw.headers.authorization
    if (!header) return undefined
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header)
    return match?.[1]
  }

  /** The `User-Agent` header. */
  userAgent(): string | undefined {
    return this.raw.headers['user-agent']
  }

  // Cookies ----------------------------------------------------------------------------------

  /**
   * An encrypted cookie's value (set with `response.cookie()`), or `fallback` when the cookie is
   * missing, was changed, belongs to another name, or has expired.
   */
  cookie<T = unknown>(name: string, fallback?: T): T | undefined {
    let entry = this.#decrypted.get(name)
    if (!this.#decrypted.has(name)) {
      const raw = this.#parsedCookies()[name]
      entry = undefined
      if (raw !== undefined) {
        try {
          const encrypter = encrypterFrom(this.#ctx.container, 'Encrypted cookies')
          entry = { value: encrypter.decrypt(raw, { purpose: cookiePurpose(name) }) }
        } catch (error) {
          if ((error as { code?: unknown }).code !== 'E_DECRYPT') throw error
        }
      }
      this.#decrypted.set(name, entry)
    }
    return entry === undefined ? fallback : (entry.value as T)
  }

  /** Every encrypted cookie that decrypts, by name. */
  cookies(): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const name of Object.keys(this.#parsedCookies())) {
      const value = this.cookie(name)
      if (value !== undefined) result[name] = value
    }
    return result
  }

  /** A plain cookie's value, as the client sent it. Never trust it. */
  plainCookie(name: string, fallback?: string): string | undefined {
    return this.#parsedCookies()[name] ?? fallback
  }

  #parsedCookies(): Record<string, string | undefined> {
    this.#cookies ??= this.raw.headers.cookie ? parseCookie(this.raw.headers.cookie) : {}
    return this.#cookies
  }

  // Client address -----------------------------------------------------------------------------

  /** The client's IP address. Behind trusted proxies, from `X-Forwarded-For`. */
  ip(): string {
    const chain = this.#addressChain()
    return chain[chain.length - 1] as string
  }

  /** Every address from the client to the app, client first. */
  ips(): string[] {
    return [...this.#addressChain()].reverse()
  }

  // Content negotiation ----------------------------------------------------------------------

  /** The content types the client accepts, best first. */
  getAcceptableContentTypes(): string[] {
    this.#types ??= this.#negotiate().mediaTypes()
    return this.#types
  }

  /** True when the client accepts at least one of the types. No `Accept` header accepts all. */
  accepts(types: string | readonly string[]): boolean {
    if (!this.raw.headers.accept) return true
    return this.#negotiate().mediaTypes([...wrap(types)]).length > 0
  }

  /** The type the client prefers among `types`, or `undefined` if it accepts none. */
  prefers(types: string | readonly string[]): string | undefined {
    if (!this.raw.headers.accept) return wrap(types)[0]
    return this.#negotiate().mediaType([...wrap(types)])
  }

  /**
   * The languages the client accepts (`Accept-Language`), best first, with `-` turned into `_`
   * as Laravel does: `['de_DE', 'de', 'en']`.
   */
  getLanguages(): string[] {
    const header = this.raw.headers['accept-language']
    if (!header) return []
    return new Negotiator({ headers: { 'accept-language': header } })
      .languages()
      .filter((language) => language !== '*')
      .map((language) => language.replace(/-/g, '_'))
  }

  /**
   * The language the client prefers among `locales`, like Laravel's `getPreferredLanguage()`: a
   * region matches its language (`de-AT` picks `de`), the first of `locales` when none matches,
   * and the client's first language when `locales` is not given.
   */
  getPreferredLanguage(locales?: readonly string[]): string | undefined {
    if (locales === undefined || locales.length === 0) return this.getLanguages()[0]
    const header = this.raw.headers['accept-language']
    if (!header) return locales[0]
    const negotiator = new Negotiator({ headers: { 'accept-language': header } })
    const available = locales.map((locale) => locale.replace(/_/g, '-'))
    const best = negotiator.language(available)
    if (best === undefined) return locales[0]
    return locales[available.indexOf(best)] ?? locales[0]
  }

  /** True when the client accepts JSON. */
  acceptsJson(): boolean {
    return this.accepts('application/json')
  }

  /** True when the client accepts HTML. */
  acceptsHtml(): boolean {
    return this.accepts('text/html')
  }

  /** True when the `Accept` header is missing or starts with `*\/*`. */
  acceptsAnyContentType(): boolean {
    const first = this.getAcceptableContentTypes()[0]
    return first === undefined || first === '*/*' || first === '*'
  }

  /** True when the client's first choice is JSON (`application/json` or `+json`). */
  wantsJson(): boolean {
    const first = this.getAcceptableContentTypes()[0]
    return first !== undefined && (first.includes('/json') || first.includes('+json'))
  }

  /**
   * True when the response should be JSON: an AJAX request that accepts anything, or a client
   * that wants JSON. The exception handler uses it.
   */
  expectsJson(): boolean {
    return (this.ajax() && this.acceptsAnyContentType()) || this.wantsJson()
  }

  /** True for `X-Requested-With: XMLHttpRequest`. */
  ajax(): boolean {
    return this.raw.headers['x-requested-with'] === 'XMLHttpRequest'
  }

  // Lifecycle (used by the router and the kernel) ---------------------------------------------

  /** True once the body has been read. */
  bodyLoaded(): boolean {
    return this.#parsed !== undefined
  }

  /**
   * Reads and parses the body, once. The router calls it before route middleware; call it
   * yourself only on routes that use `.withoutBodyParsing()`.
   */
  async loadBody(): Promise<void> {
    if (this.#parsed !== undefined) return
    const parsed = await parseBody(this.raw, this.#config.body, this.#tmpFiles)
    // Text bodies stay as sent; structured input is trimmed and '' becomes null, as in Laravel.
    this.#parsed =
      typeof parsed.body === 'string'
        ? parsed
        : { ...parsed, body: cleanInput(parsed.body, this.#config.input) }
    this.#input = undefined
  }

  /** Temporary upload files to delete when the response finishes. */
  temporaryFiles(): readonly string[] {
    return this.#tmpFiles
  }

  #field(key: string): unknown {
    const body = this.#parsed?.body
    return body !== null && typeof body === 'object'
      ? (body as Record<string, unknown>)[key]
      : undefined
  }

  #trustsSocket(): boolean {
    return this.#trust(normalizeAddress(this.raw.socket.remoteAddress), 0)
  }

  #addressChain(): string[] {
    this.#chain ??= forwardedChain(
      normalizeAddress(this.raw.socket.remoteAddress),
      joined(this.raw.headers['x-forwarded-for']),
      this.#trust,
    )
    return this.#chain
  }

  #negotiate(): Negotiator {
    this.#negotiator ??= new Negotiator({ headers: { accept: this.raw.headers.accept } })
    return this.#negotiator
  }
}

function first(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value.join(',') : value
  if (text === undefined) return undefined
  const comma = text.indexOf(',')
  return (comma === -1 ? text : text.slice(0, comma)).trim()
}

function joined(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value.join(',') : value
}

function wrap(types: string | readonly string[]): readonly string[] {
  return typeof types === 'string' ? [types] : types
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  return false
}

const patternCache = new Map<string, RegExp>()

/** Laravel's `Str::is()`: `*` matches any run of characters, everything else is literal. */
export function matchesPattern(pattern: string, value: string): boolean {
  if (pattern === value) return true
  let regex = patternCache.get(pattern)
  if (!regex) {
    const source = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    regex = new RegExp(`^${source.join('.*')}$`, 's')
    if (patternCache.size < 1000) patternCache.set(pattern, regex)
  }
  return regex.test(value)
}

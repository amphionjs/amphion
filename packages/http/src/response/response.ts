import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { basename } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Application, parseDuration } from '@amphion/core'
import { stringifySetCookie } from 'cookie'
import mime from 'mime-types'
import type { Duration, ResolvedHttpConfig } from '../config.ts'
import type { HttpContext } from '../context.ts'
import { CookieTooLargeException } from '../exceptions/errors.ts'
import { NotFoundHttpException } from '../exceptions/http-exception.ts'
import { cookiePurpose, encrypterFrom } from '../support/encryption.ts'
import { SafeHtml } from '../support/html.ts'
import { Redirector } from './redirector.ts'

type Body =
  | { kind: 'none' }
  | { kind: 'text'; value: string }
  | { kind: 'buffer'; value: Uint8Array }
  | { kind: 'json'; value: unknown }
  | { kind: 'stream'; value: Readable }
  | { kind: 'file'; path: string; attachment: string | undefined }

const NONE: Body = { kind: 'none' }
const CONTENT_HEADERS = ['content-type', 'content-length', 'content-disposition', 'location']

/** A header value as `header()` accepts it. */
export type HeaderValue = string | number | readonly string[]

/** Options for `response.cookie()`. Unset options come from `config/http.ts` (`cookies`). */
export interface CookieOptions {
  /** How long the cookie lives: milliseconds or a duration such as `'2h'`. Default: the session. */
  maxAge?: Duration
  /** When the cookie expires. Prefer `maxAge`. */
  expires?: Date
  path?: string
  domain?: string
  /** Default: on in production and on HTTPS requests. */
  secure?: boolean
  /** Default: `true`. */
  httpOnly?: boolean
  /** Default: `'lax'`. `'none'` always sets `Secure`. */
  sameSite?: 'lax' | 'strict' | 'none'
  /** CHIPS: a cookie partitioned by the top-level site. */
  partitioned?: boolean
  priority?: 'low' | 'medium' | 'high'
}

/** Browsers refuse a `Set-Cookie` larger than this. */
const MAX_COOKIE_SIZE = 4096

/**
 * The response being built for a request, like Laravel's `Response`. Nothing is written to the
 * socket until the middleware stack has finished, so "after" middleware can still change the
 * status, headers and body.
 *
 * A route handler can also return a value: a string is sent as HTML, an object or array as JSON.
 */
export class Response {
  /** Node's response. Writing to it directly bypasses this object. */
  readonly raw: ServerResponse
  readonly #ctx: HttpContext
  #status = 200
  readonly #headers = new Map<string, string | string[]>()
  #body: Body = NONE
  readonly #config: ResolvedHttpConfig
  readonly #cookies = new Map<string, string>()
  #nonce: string | undefined

  constructor(raw: ServerResponse, ctx: HttpContext, config: ResolvedHttpConfig) {
    this.raw = raw
    this.#ctx = ctx
    this.#config = config
  }

  // Status and headers -----------------------------------------------------------------------

  /** Sets the status code. */
  status(code: number): this {
    this.#status = code
    return this
  }

  /** The status code. */
  get statusCode(): number {
    return this.#status
  }

  /** Sets a header, replacing any value it had. */
  header(name: string, value: HeaderValue): this {
    this.#headers.set(
      name.toLowerCase(),
      typeof value === 'number' ? String(value) : typeof value === 'string' ? value : [...value],
    )
    return this
  }

  /** Adds a value to a header, keeping the values it had (for `Vary` or `Set-Cookie`). */
  appendHeader(name: string, value: string): this {
    const key = name.toLowerCase()
    const existing = this.#headers.get(key)
    if (existing === undefined) this.#headers.set(key, value)
    else this.#headers.set(key, [...(Array.isArray(existing) ? existing : [existing]), value])
    return this
  }

  /** Sets several headers. */
  withHeaders(headers: Record<string, HeaderValue>): this {
    for (const [name, value] of Object.entries(headers)) this.header(name, value)
    return this
  }

  /** One header's value. */
  getHeader(name: string): string | string[] | undefined {
    return this.#headers.get(name.toLowerCase())
  }

  /** True when the header is set. */
  hasHeader(name: string): boolean {
    return this.#headers.has(name.toLowerCase())
  }

  /** Removes a header. */
  removeHeader(name: string): this {
    this.#headers.delete(name.toLowerCase())
    return this
  }

  /** Every header set so far, with lower-case names. */
  getHeaders(): Record<string, string | string[]> {
    return Object.fromEntries(this.#headers)
  }

  // Content Security Policy ------------------------------------------------------------------

  /**
   * This response's CSP nonce: 128 random bits, made on first use. `SecurityHeaders` adds it to
   * the policy's `script-src` and `style-src`, so a `<script nonce="…">` printed with it runs
   * while injected scripts do not. Each response gets a new one.
   */
  cspNonce(): string {
    this.#nonce ??= randomBytes(16).toString('base64')
    return this.#nonce
  }

  /** The nonce if {@link cspNonce} was called, without making one. */
  usedCspNonce(): string | undefined {
    return this.#nonce
  }

  // Bodies -----------------------------------------------------------------------------------

  /**
   * Sets the body. A string or `SafeHtml` is sent as HTML, a Buffer as binary, a stream is piped,
   * and anything else as JSON.
   */
  send(body: unknown, status?: number): this {
    if (status !== undefined) this.#status = status
    if (typeof body === 'string') this.#body = { kind: 'text', value: body }
    else if (body instanceof Uint8Array) this.#body = { kind: 'buffer', value: body }
    else if (body instanceof Readable) this.#body = { kind: 'stream', value: body }
    else if (body instanceof SafeHtml) this.#body = { kind: 'text', value: body.value }
    else if (body === undefined) this.#body = NONE
    else this.#body = { kind: 'json', value: body }
    return this
  }

  /** Sends a value as JSON. */
  json(data: unknown, status?: number): this {
    if (status !== undefined) this.#status = status
    this.#body = { kind: 'json', value: data }
    return this
  }

  /** An empty response, `204 No Content` by default. */
  noContent(status = 204): this {
    this.#status = status
    this.#body = NONE
    return this
  }

  /** Pipes a readable stream to the client. */
  stream(stream: Readable, status?: number): this {
    if (status !== undefined) this.#status = status
    this.#body = { kind: 'stream', value: stream }
    return this
  }

  /** Sends a file to show in the browser, with its type guessed from the extension. */
  file(path: string): this {
    this.#body = { kind: 'file', path, attachment: undefined }
    return this
  }

  /** Sends a file as a download, named `name` (or the file's own name). */
  download(path: string, name?: string): this {
    this.#body = { kind: 'file', path, attachment: name ?? basename(path) }
    return this
  }

  /** The body that will be sent, as the handler set it. */
  getContent(): unknown {
    const body = this.#body
    switch (body.kind) {
      case 'none':
        return undefined
      case 'file':
        return body.path
      default:
        return body.value
    }
  }

  /** True when a body has been set. */
  hasContent(): boolean {
    return this.#body.kind !== 'none'
  }

  // Cookies ----------------------------------------------------------------------------------

  /**
   * Sets a cookie, **encrypted** with the app key, like Laravel's encrypted cookies. Any
   * JSON-serializable value works. The value only decrypts under the same name, and stops
   * decrypting once `maxAge` has passed, even if the browser keeps it longer. Read it with
   * `request.cookie(name)`.
   */
  cookie(name: string, value: unknown, options: CookieOptions = {}): this {
    const lifetime = lifetimeOf(options)
    const encrypted = encrypterFrom(this.#ctx.container, 'Encrypted cookies').encrypt(value, {
      purpose: cookiePurpose(name),
      ...(lifetime === undefined ? {} : { expiresIn: Math.max(lifetime, 0) }),
    })
    return this.#queue(name, encrypted, options)
  }

  /**
   * Sets a cookie as plain text, readable and changeable by the client. Use it only for values
   * that scripts must read or that are not worth protecting; read it with `request.plainCookie()`.
   */
  plainCookie(name: string, value: string, options: CookieOptions = {}): this {
    return this.#queue(name, value, options)
  }

  /** Tells the browser to delete a cookie. Pass the same `path` and `domain` it was set with. */
  clearCookie(name: string, options: Pick<CookieOptions, 'path' | 'domain'> = {}): this {
    return this.#queue(name, '', { ...options, maxAge: 0, expires: new Date(0) })
  }

  /** The `Set-Cookie` headers queued so far. */
  getCookies(): string[] {
    return [...this.#cookies.values()]
  }

  #queue(name: string, value: string, options: CookieOptions): this {
    const defaults = this.#config.cookies
    const sameSite = options.sameSite ?? defaults.sameSite
    const secure =
      sameSite === 'none' ||
      (options.secure ??
        defaults.secure ??
        ((this.#ctx.container instanceof Application && this.#ctx.container.isProduction()) ||
          this.#ctx.request.secure()))
    const lifetime = lifetimeOf(options)
    const path = options.path ?? defaults.path
    const domain = options.domain ?? defaults.domain
    const header = stringifySetCookie({
      name,
      value,
      path,
      domain,
      secure,
      sameSite,
      httpOnly: options.httpOnly ?? defaults.httpOnly,
      partitioned: options.partitioned,
      priority: options.priority,
      expires: options.expires,
      maxAge: lifetime === undefined ? undefined : Math.max(Math.floor(lifetime / 1000), 0),
    })
    if (header.length > MAX_COOKIE_SIZE) {
      throw new CookieTooLargeException(
        `The cookie "${name}" is ${header.length} bytes; browsers accept at most ${MAX_COOKIE_SIZE}.`,
      )
    }
    this.#cookies.set(`${name};${path};${domain ?? ''}`, header)
    return this
  }

  // Redirects --------------------------------------------------------------------------------

  /**
   * Redirects, like Laravel's `redirect()`. With a URL, redirects there; without one, returns a
   * {@link Redirector}: `response.redirect().route('posts.show', { post: 1 })`.
   */
  redirect(): Redirector
  redirect(url: string, status?: number): this
  redirect(url?: string, status = 302): Redirector | this {
    const redirector = new Redirector(this, this.#ctx)
    if (url === undefined) return redirector
    redirector.to(url, status)
    return this
  }

  // Used by the kernel -----------------------------------------------------------------------

  /**
   * Clears the status, the body and the content headers, keeping headers such as CORS. The
   * exception handler calls it before rendering an error.
   */
  reset(): this {
    this.#status = 200
    this.#body = NONE
    for (const name of CONTENT_HEADERS) this.#headers.delete(name)
    return this
  }

  /** True once the response has been written, by {@link flush} or through {@link raw}. */
  get sent(): boolean {
    return this.raw.headersSent || this.raw.writableEnded
  }

  /** Writes the status, headers and body to the socket. The kernel calls it once. */
  async flush(): Promise<void> {
    if (this.sent) return
    const raw = this.raw
    const body = this.#body
    const empty =
      this.#status === 204 || this.#status === 304 || (this.#status >= 100 && this.#status < 200)

    let payload: string | Uint8Array | undefined
    if (!empty) {
      if (body.kind === 'text') {
        payload = body.value
        this.#default('content-type', 'text/html; charset=utf-8')
      } else if (body.kind === 'json') {
        payload = JSON.stringify(body.value) ?? 'null'
        this.#default('content-type', 'application/json; charset=utf-8')
      } else if (body.kind === 'buffer') {
        payload = body.value
        this.#default('content-type', 'application/octet-stream')
      } else if (body.kind === 'file') {
        await this.#prepareFile(body.path, body.attachment)
      } else if (body.kind === 'stream') {
        this.#default('content-type', 'application/octet-stream')
      }
    }
    if (payload !== undefined) {
      this.#headers.set(
        'content-length',
        String(typeof payload === 'string' ? Buffer.byteLength(payload) : payload.byteLength),
      )
    } else if (body.kind === 'none' && !empty) {
      this.#headers.set('content-length', '0')
    }

    raw.statusCode = this.#status
    for (const [name, value] of this.#headers) raw.setHeader(name, value)
    if (this.#cookies.size > 0) {
      const existing = this.#headers.get('set-cookie')
      raw.setHeader('set-cookie', [
        ...(existing === undefined ? [] : Array.isArray(existing) ? existing : [existing]),
        ...this.#cookies.values(),
      ])
    }

    if (empty || payload !== undefined || body.kind === 'none') {
      if (empty && body.kind === 'stream') body.value.destroy()
      raw.end(empty ? undefined : payload)
      return
    }
    if (raw.req.method === 'HEAD') {
      if (body.kind === 'stream') body.value.destroy()
      raw.end()
      return
    }
    const source =
      body.kind === 'stream' ? body.value : createReadStream((body as { path: string }).path)
    await pipeline(source, raw)
  }

  #default(name: string, value: string): void {
    if (!this.#headers.has(name)) this.#headers.set(name, value)
  }

  async #prepareFile(path: string, attachment: string | undefined): Promise<void> {
    const info = await stat(path).catch(() => undefined)
    if (!info?.isFile()) throw new NotFoundHttpException('File Not Found')
    this.#default('content-type', mime.contentType(basename(path)) || 'application/octet-stream')
    this.#headers.set('content-length', String(info.size))
    this.#headers.set('last-modified', info.mtime.toUTCString())
    if (attachment !== undefined)
      this.#default('content-disposition', contentDisposition(attachment))
  }
}

/** The cookie's lifetime in milliseconds, from `maxAge` or `expires`. */
function lifetimeOf(options: CookieOptions): number | undefined {
  if (options.maxAge !== undefined) return parseDuration(options.maxAge)
  if (options.expires !== undefined) return options.expires.getTime() - Date.now()
  return undefined
}

/** `attachment; filename="..."; filename*=UTF-8''...` (RFC 6266), safe for any file name. */
export function contentDisposition(name: string, type = 'attachment'): string {
  const clean = basename(name.replace(/\\/g, '/')).replace(/[\r\n]/g, '')
  const fallback = clean.replace(/[^\x20-\x7e]|["\\%]/g, '_')
  const encoded = encodeURIComponent(clean).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return fallback === clean && !/%/.test(clean)
    ? `${type}; filename="${clean}"`
    : `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`
}

import type { Stats } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { HttpContext } from '../../context.ts'
import type { NextFn } from '../middleware.ts'

/**
 * Serves the files in `public/`, the way `php artisan serve` does, so an app needs no separate web
 * server for its assets. A request that matches no file goes on to the router.
 *
 * - Only `GET` and `HEAD`, and only paths whose last segment has a dot (`/robots.txt`,
 *   `/build/assets/app-4f2a.js`), so routes like `/dashboard` never touch the disk.
 * - Never a dotfile (except under `/.well-known/`, for ACME challenges and `security.txt`), a
 *   `..` segment, an encoded slash or a file a symlink leads out of the folder.
 * - An `ETag` and `Last-Modified`, with `304 Not Modified` for a matching `If-None-Match` or
 *   `If-Modified-Since`; files under `/build/` (Vite's output, hashed names) are cached for a year
 *   (`static.immutable` lists other folders).
 *
 * It is global middleware, after `SecurityHeaders` (so files get the same headers). Turn it off with
 * `static: false` in `config/http.ts`, or set another folder with `static: { root: 'dist' }`.
 */
export class ServeStaticFiles {
  readonly #root: string | undefined
  readonly #immutable: readonly string[]
  #realRoot: string | undefined

  /**
   * `root` is the folder to serve, or `undefined` to serve nothing. `immutable` lists the URL
   * folders whose files may be cached forever (their names change with their content).
   */
  constructor(root: string | undefined, immutable: readonly string[] = ['/build/']) {
    this.#root = root
    this.#immutable = immutable.map((prefix) => `/${prefix.replace(/^\/+|\/+$/g, '')}/`)
  }

  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const { request, response } = ctx
    const method = request.method()
    if (this.#root === undefined || (method !== 'GET' && method !== 'HEAD')) return next()
    const found = await this.#find(request.pathname())
    if (found === undefined) return next()

    const [file, info] = found
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
    response.header('etag', etag)
    response.header('last-modified', info.mtime.toUTCString())
    if (this.#immutable.some((prefix) => request.pathname().startsWith(prefix))) {
      response.header('cache-control', 'public, max-age=31536000, immutable')
    }
    if (
      notModified(request.header('if-none-match'), request.header('if-modified-since'), etag, info)
    ) {
      response.status(304).send(undefined)
      return
    }
    response.status(200).file(file)
  }

  /** The real path and stats of the file the URL names, or `undefined`. */
  async #find(pathname: string): Promise<[string, Stats] | undefined> {
    const lastSlash = pathname.lastIndexOf('/')
    if (!pathname.slice(lastSlash + 1).includes('.')) return undefined

    const segments: string[] = []
    for (const [index, encoded] of pathname.split('/').entries()) {
      if (encoded === '') continue
      let segment: string
      try {
        segment = decodeURIComponent(encoded)
      } catch {
        return undefined
      }
      // Dotfiles (and `.`/`..`), encoded separators and NUL never name a public file. RFC 8615's
      // /.well-known/ is the one dot folder meant for the public.
      const wellKnown = index === 1 && segment === '.well-known'
      if ((segment.startsWith('.') && !wellKnown) || /[/\\\0]/.test(segment)) return undefined
      segments.push(segment)
    }
    if (segments.length === 0) return undefined

    const root = await this.#resolveRoot()
    if (root === undefined) return undefined
    let real: string
    try {
      real = await realpath(join(root, ...segments))
    } catch {
      return undefined
    }
    // A symlink inside public/ must not lead out of it.
    if (!real.startsWith(root + sep)) return undefined
    const info = await stat(real).catch(() => undefined)
    return info?.isFile() ? [real, info] : undefined
  }

  async #resolveRoot(): Promise<string | undefined> {
    if (this.#realRoot !== undefined) return this.#realRoot
    // Not cached while it is missing: `vite` may create public/ after the server started.
    this.#realRoot = await realpath(this.#root as string).catch(() => undefined)
    return this.#realRoot
  }
}

function notModified(
  ifNoneMatch: string | undefined,
  ifModifiedSince: string | undefined,
  etag: string,
  info: Stats,
): boolean {
  if (ifNoneMatch !== undefined) {
    // Weak comparison (RFC 9110 §13.1.2): W/"x" matches "x".
    const weak = (tag: string) => tag.trim().replace(/^W\//, '')
    return (
      ifNoneMatch.trim() === '*' || ifNoneMatch.split(',').some((tag) => weak(tag) === weak(etag))
    )
  }
  if (ifModifiedSince !== undefined) {
    const since = Date.parse(ifModifiedSince)
    return !Number.isNaN(since) && Math.floor(info.mtimeMs / 1000) * 1000 <= since
  }
  return false
}

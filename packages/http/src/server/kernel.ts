import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { type Container, RequestContext } from '@amphion/core'
import type { ResolvedHttpConfig } from '../config.ts'
import { HttpContext } from '../context.ts'
import type { ExceptionHandler } from '../exceptions/handler.ts'
import type { MiddlewareConfig, ResolvedMiddleware } from '../middleware/middleware.ts'
import { runPipeline, terminableMiddleware } from '../middleware/pipeline.ts'
import { Request } from '../request/request.ts'
import { Response } from '../response/response.ts'
import { REQUEST_KEY } from '../routing/keys.ts'
import type { Router } from '../routing/router.ts'
import { compileTrust, normalizeAddress, type TrustFunction } from '../support/proxy.ts'

const REQUEST_ID = /^[\w.:-]{1,128}$/

/**
 * Handles every request, like Laravel's HTTP kernel:
 *
 * 1. opens a request scope (`AsyncLocalStorage`) and builds the {@link HttpContext};
 * 2. runs the global middleware around the router (match, body, route middleware, action);
 * 3. renders any error with the exception handler;
 * 4. writes the response, then runs `terminate()` middleware and deletes temporary uploads.
 */
export class HttpKernel {
  readonly #container: Container
  readonly #router: Router
  readonly #middleware: MiddlewareConfig
  readonly #handler: ExceptionHandler
  readonly #config: ResolvedHttpConfig
  readonly #trust: TrustFunction
  #global: readonly ResolvedMiddleware[] | undefined
  readonly #reported = new WeakSet<object>()

  constructor(
    container: Container,
    router: Router,
    middleware: MiddlewareConfig,
    handler: ExceptionHandler,
    config: ResolvedHttpConfig,
  ) {
    this.#container = container
    this.#router = router
    this.#middleware = middleware
    this.#handler = handler
    this.#config = config
    this.#trust = compileTrust(config.trustProxy)
  }

  /** The `node:http` request listener. */
  readonly listener = (request: IncomingMessage, response: ServerResponse): void => {
    void this.handle(request, response)
  }

  /** Handles one request. Resolves once the response is written and cleanup has run. */
  handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const id = this.#requestId(request)
    const ctx = new HttpContext(
      id,
      { request, response },
      this.#container,
      this.#config,
      this.#trust,
    )
    ctx.response.header('x-request-id', id)
    return RequestContext.run(() => this.#handle(ctx), { id, container: this.#container })
  }

  async #handle(ctx: HttpContext): Promise<void> {
    const store = RequestContext.getOrFail()
    store.instances.set(HttpContext, ctx)
    store.instances.set(Request, ctx.request)
    store.instances.set(Response, ctx.response)
    // Packages that cannot import @amphion/http (the paginators of @amphion/database) read the
    // current request from here.
    store.data.set(REQUEST_KEY, ctx.request)

    try {
      this.#global ??= this.#middleware.resolve(this.#middleware.getGlobal())
      await runPipeline(
        ctx,
        this.#global,
        () => this.#router.dispatch(ctx, this.#renderError),
        this.#container,
        this.#renderError,
      )
      await this.#flush(ctx)
      for (const middleware of terminableMiddleware(ctx)) {
        try {
          await middleware.terminate?.(ctx)
        } catch (error) {
          this.#report(error, ctx)
        }
      }
    } finally {
      for (const path of ctx.request.temporaryFiles()) await unlink(path).catch(() => {})
    }
  }

  async #flush(ctx: HttpContext): Promise<void> {
    try {
      await ctx.response.flush()
    } catch (error) {
      if (ctx.response.sent) {
        // A stream failed halfway: the status is gone, so close the connection.
        this.#report(error, ctx)
        ctx.response.raw.destroy()
        return
      }
      await this.#renderError(ctx, error)
      try {
        await ctx.response.flush()
      } catch (fatal) {
        this.#fail(ctx, fatal)
      }
    }
  }

  /** Reports an error once, then renders it into the response. */
  readonly #renderError = async (ctx: HttpContext, error: unknown): Promise<void> => {
    this.#report(error, ctx)
    try {
      ctx.response.reset()
      await this.#handler.render(error, ctx)
    } catch (renderError) {
      this.#report(renderError, ctx)
      ctx.response.reset().status(500).send('Server Error')
    }
  }

  #report(error: unknown, ctx: HttpContext): void {
    if (error !== null && typeof error === 'object') {
      if (this.#reported.has(error)) return
      this.#reported.add(error)
    }
    try {
      this.#handler.report(error, ctx)
    } catch (reportError) {
      console.error('The exception handler failed to report an error:', reportError, error)
    }
  }

  #fail(ctx: HttpContext, error: unknown): void {
    this.#report(error, ctx)
    const raw = ctx.response.raw
    if (raw.headersSent) {
      raw.destroy()
      return
    }
    raw.statusCode = 500
    raw.setHeader('content-type', 'text/plain; charset=utf-8')
    raw.end('Server Error')
  }

  #requestId(request: IncomingMessage): string {
    const incoming = request.headers['x-request-id']
    if (
      typeof incoming === 'string' &&
      REQUEST_ID.test(incoming) &&
      this.#trust(normalizeAddress(request.socket.remoteAddress), 0)
    ) {
      return incoming
    }
    return randomUUID()
  }
}

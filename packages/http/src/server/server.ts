import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Application } from '@amphion/core'
import type { ResolvedHttpConfig } from '../config.ts'
import type { HttpKernel } from './kernel.ts'

/**
 * The HTTP server: Node's `node:http` server with Amphion's kernel and safe limits (header and
 * request timeouts, header size). When the app terminates (Ctrl+C, SIGTERM), it stops accepting
 * connections and waits for requests in flight.
 *
 * ```ts
 * // server.ts
 * await app.boot()
 * const { port } = await app.make(HttpServer).listen(config('app.port'))
 * await app.start()
 * ```
 */
export class HttpServer {
  /** Node's server. */
  readonly server: Server
  readonly #app: Application
  #closing: Promise<void> | undefined
  #hooked = false

  constructor(app: Application, kernel: HttpKernel, config: ResolvedHttpConfig) {
    this.#app = app
    const headersTimeout = Math.min(config.headersTimeout, config.requestTimeout)
    this.server = createServer(
      {
        headersTimeout,
        requestTimeout: config.requestTimeout,
        // Node only checks the two timeouts above at this interval (30 s by default), so a slow
        // client could otherwise hold a connection for up to twice the timeout.
        connectionsCheckingInterval: Math.min(
          30_000,
          Math.max(250, Math.floor(headersTimeout / 4)),
        ),
        keepAliveTimeout: config.keepAliveTimeout,
        maxHeaderSize: config.maxHeaderSize,
      },
      kernel.listener,
    )
  }

  /** Starts listening. Port `0` picks a free port. Resolves with the address. */
  listen(port = 0, host?: string): Promise<AddressInfo> {
    if (!this.#hooked) {
      this.#hooked = true
      this.#app.terminating(() => this.close())
    }
    return new Promise((resolve, reject) => {
      const onError = (error: Error): void => reject(error)
      this.server.once('error', onError)
      this.server.listen(port, host, () => {
        this.server.off('error', onError)
        resolve(this.server.address() as AddressInfo)
      })
    })
  }

  /** True while the server accepts connections. */
  get listening(): boolean {
    return this.server.listening
  }

  /**
   * Stops accepting connections, closes idle keep-alive connections, and resolves once the
   * requests in flight have finished.
   */
  close(): Promise<void> {
    if (!this.server.listening) return Promise.resolve()
    this.#closing ??= new Promise<void>((resolve, reject) => {
      this.server.close((error) => (error ? reject(error) : resolve()))
      this.server.closeIdleConnections()
    })
    return this.#closing
  }
}

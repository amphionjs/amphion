import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { Application, Container, type ProviderEntry } from '@amphion/core'
import { afterEach } from 'vitest'
import {
  HttpServer,
  HttpServiceProvider,
  type MiddlewareConfig,
  type Router,
} from '../src/index.ts'

export interface TestServer {
  app: Application
  /** `http://127.0.0.1:<port>` */
  url: string
  /** `fetch()` against the server: `request('/users/1')`. */
  request(path: string, init?: RequestInit): Promise<globalThis.Response>
  /** A raw `node:http` request, for headers `fetch()` refuses to set (such as `Host`). */
  raw(path: string, options?: RawOptions): Promise<RawResponse>
}

export interface RawOptions {
  method?: string
  headers?: Record<string, string>
  body?: string | Buffer
}

export interface RawResponse {
  status: number
  headers: IncomingHttpHeaders
  body: string
}

export interface ServeOptions {
  routes?: (router: Router) => unknown
  api?: (router: Router) => unknown
  middleware?: (middleware: MiddlewareConfig) => void
  config?: Record<string, unknown>
  providers?: ProviderEntry[]
  environment?: string
}

const open: Application[] = []

afterEach(async () => {
  for (const app of open.splice(0)) await app.terminate()
  Container.setInstance(undefined)
})

/** Boots an app with the HTTP layer and the given routes, listening on a free port. */
export async function serve(options: ServeOptions = {}): Promise<TestServer> {
  const app = Application.configure({ basePath: import.meta.dirname })
    .withProviders([...(options.providers ?? []), HttpServiceProvider])
    .withConfig(options.config ?? {})
    .withEnvironment(options.environment ?? 'testing')
    .withRouting({
      ...(options.routes ? { web: options.routes } : {}),
      ...(options.api ? { api: options.api } : {}),
    })
    .withMiddleware(options.middleware ?? (() => {}))
    .create()
  open.push(app)
  await app.boot()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  const url = `http://127.0.0.1:${port}`
  return {
    app,
    url,
    request: (path, init) => fetch(url + path, init),
    raw: (path, raw = {}) => rawRequest(port, path, raw),
  }
}

/** Sends one request with `node:http` and collects the whole response. */
export function rawRequest(
  port: number,
  path: string,
  options: RawOptions = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        )
        response.on('error', reject)
      },
    )
    request.on('error', reject)
    request.end(options.body)
  })
}

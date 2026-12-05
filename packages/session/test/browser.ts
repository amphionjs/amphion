import type { TestServer } from '../../http/test/helpers.ts'

/** A browser in miniature: keeps cookies between requests and never follows redirects. */
export class Browser {
  readonly cookies: Map<string, string> = new Map()
  readonly server: TestServer

  constructor(server: TestServer) {
    this.server = server
  }

  async request(path: string, init: RequestInit = {}): Promise<globalThis.Response> {
    const headers = new Headers(init.headers)
    if (this.cookies.size > 0) {
      headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    }
    const response = await this.server.request(path, { ...init, headers, redirect: 'manual' })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      const name = pair.slice(0, index)
      const value = pair.slice(index + 1)
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  /** Posts a form, as a browser would. */
  post(
    path: string,
    fields: Record<string, string>,
    headers: Record<string, string> = {},
  ): Promise<globalThis.Response> {
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(fields).toString(),
    })
  }

  /** The CSRF token the app gave this browser, read through a page. */
  async token(): Promise<string> {
    const body = (await (await this.request('/token')).json()) as { token: string }
    return body.token
  }
}

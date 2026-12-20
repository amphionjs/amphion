import { describe, expect, it } from 'vitest'
import { cspNonce, html, Route, raw, SafeHtml, SecurityHeaders } from '../src/index.ts'
import { serve } from './helpers.ts'

const DEFAULT_CSP =
  "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'"

function nonceIn(policy: string | null): string | undefined {
  return /'nonce-([^']+)'/.exec(String(policy))?.[1]
}

describe('CSP nonces', () => {
  it('are added to script-src and style-src when the response used one, and differ per response', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/page', () => html`<script nonce="${cspNonce()}">1</script>`)
        Route.get('/plain', () => 'plain')
      },
    })
    const first = await request('/page')
    const policy = String(first.headers.get('content-security-policy'))
    const nonce = nonceIn(policy)
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(await first.text()).toBe(`<script nonce="${nonce}">1</script>`)
    expect(policy).toBe(
      `${DEFAULT_CSP}; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'`,
    )
    const second = nonceIn((await request('/page')).headers.get('content-security-policy'))
    expect(second).not.toBe(nonce)
    // No nonce used: the configured policy as it is.
    expect((await request('/plain')).headers.get('content-security-policy')).toBe(DEFAULT_CSP)
  })

  it("extend the app's own directives and replace 'none'", async () => {
    const { request } = await serve({
      config: {
        http: {
          headers: {
            contentSecurityPolicy: "default-src 'none'; script-src 'self' https://cdn.test",
          },
        },
      },
      routes: () => Route.get('/', ({ response }) => response.cspNonce()),
    })
    const response = await request('/')
    const nonce = await response.text()
    expect(response.headers.get('content-security-policy')).toBe(
      `default-src 'none'; script-src 'self' https://cdn.test 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
    )
  })

  it('leave a policy without the directive or default-src alone', async () => {
    const { request } = await serve({
      config: { http: { headers: { contentSecurityPolicy: "frame-ancestors 'self'" } } },
      routes: () => Route.get('/', ({ response }) => response.cspNonce()),
    })
    const response = await request('/')
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
  })

  it('take sources from contributors, which cannot break out of the directive', async () => {
    const { app, request } = await serve({
      routes: () => {
        Route.get('/', () => 'ok')
        Route.get('/other', () => 'other')
      },
    })
    app.make(SecurityHeaders).contribute((ctx) =>
      ctx.request.path() === '/'
        ? {
            'connect-src': ['ws://localhost:5173'],
            'script-src': ['http://localhost:5173; script-src *'],
          }
        : undefined,
    )
    const policy = String((await request('/')).headers.get('content-security-policy'))
    expect(policy).toContain("connect-src 'self' ws://localhost:5173")
    expect(policy).toContain("script-src 'self' http://localhost:5173script-src*")
    expect(policy.split(';')).toHaveLength(7)
    expect((await request('/other')).headers.get('content-security-policy')).toBe(DEFAULT_CSP)
  })

  it('cspNonce() outside a request throws', () => {
    expect(() => cspNonce()).toThrow(/only available while a request is handled/)
  })
})

describe('html', () => {
  it('escapes values, keeps SafeHtml and is sent as HTML', async () => {
    const name = '<img src=x onerror="alert(1)">'
    const page = html`<p title="${name}">${name} ${raw('<b>ok</b>')} ${[html`<i>${'&'}</i>`, 1]}${null}${false}</p>`
    expect(page).toBeInstanceOf(SafeHtml)
    expect(page.value).toBe(
      '<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt; <b>ok</b> <i>&amp;</i>1</p>',
    )
    const { request } = await serve({ routes: () => Route.get('/', () => page) })
    const response = await request('/')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toBe(page.value)
  })
})

describe('preferred language', () => {
  it("follows Accept-Language's order and q-values, like Laravel", async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/languages', ({ request }) => request.getLanguages())
        Route.get('/preferred', ({ request }) => ({
          any: request.getPreferredLanguage() ?? null,
          pick: request.getPreferredLanguage(['en', 'de']) ?? null,
        }))
      },
    })
    const ask = async (path: string, header?: string) =>
      (await request(path, header ? { headers: { 'accept-language': header } } : {})).json()
    expect(await ask('/languages', 'de-AT,de;q=0.9,en;q=0.5,*;q=0.1')).toEqual([
      'de_AT',
      'de',
      'en',
    ])
    expect(await ask('/preferred', 'de-AT,en;q=0.5')).toEqual({ any: 'de_AT', pick: 'de' })
    expect(await ask('/preferred', 'en;q=0.4,de;q=0.8')).toEqual({ any: 'de', pick: 'de' })
    expect(await ask('/preferred', 'fr')).toEqual({ any: 'fr', pick: 'en' })
    expect(await ask('/preferred')).toEqual({ any: null, pick: 'en' })
  })
})

describe('found by the review', () => {
  it("keeps a policy's 'unsafe-inline' working instead of disabling it with a nonce", async () => {
    const { request } = await serve({
      config: {
        http: {
          headers: {
            contentSecurityPolicy: "default-src 'self'; style-src 'self' 'unsafe-inline'",
          },
        },
      },
      routes: () => Route.get('/', ({ response }) => response.cspNonce()),
    })
    const response = await request('/')
    const nonce = await response.text()
    // Scripts get the nonce; styles keep 'unsafe-inline', which a nonce would turn off.
    expect(response.headers.get('content-security-policy')).toBe(
      `default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'nonce-${nonce}'`,
    )
  })

  it('follows the fallback rules: -elem directives, and directives that never fall back', async () => {
    const { app, request } = await serve({
      config: {
        http: {
          headers: {
            contentSecurityPolicy:
              "default-src 'self'; script-src 'self' https://cdn.test; script-src-elem 'self' https://cdn.test",
          },
        },
      },
      routes: () => Route.get('/', ({ response }) => response.cspNonce()),
    })
    app.make(SecurityHeaders).contribute(() => ({
      'script-src': ['http://localhost:5173'],
      'form-action': ['https://elsewhere.test'],
      'worker-src': ['blob:'],
    }))
    const response = await request('/')
    const nonce = await response.text()
    const policy = String(response.headers.get('content-security-policy'))
    // The -elem form wins for <script> elements: it gets the nonce and the source too.
    expect(policy).toContain(
      `script-src-elem 'self' https://cdn.test http://localhost:5173 'nonce-${nonce}'`,
    )
    expect(policy).toContain(
      `script-src 'self' https://cdn.test http://localhost:5173 'nonce-${nonce}'`,
    )
    // worker-src falls back to script-src (not default-src), so it keeps the CDN and the origin.
    expect(policy).toContain("worker-src 'self' https://cdn.test http://localhost:5173 blob:")
    // form-action has no fallback: missing, it allows everything, so nothing is added.
    expect(policy).not.toContain('form-action')
  })
})

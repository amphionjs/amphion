import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterAll, describe, expect, it } from 'vitest'
import {
  abort,
  abortIf,
  abortUnless,
  contentDisposition,
  type HttpContext,
  HttpException,
  Route,
} from '../src/index.ts'
import { serve } from './helpers.ts'

const dir = mkdtempSync(join(tmpdir(), 'amphion-response-'))
const file = join(dir, 'report.csv')
writeFileSync(file, 'a,b\n1,2\n')

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('bodies and headers', () => {
  it('sets status, headers and JSON', async () => {
    const { request } = await serve({
      routes: () =>
        Route.get('/r', ({ response }) => {
          response
            .status(201)
            .header('X-One', '1')
            .withHeaders({ 'x-two': 2, 'x-list': ['a', 'b'] })
            .appendHeader('vary', 'Accept')
            .appendHeader('vary', 'Origin')
            .json({ ok: true })
        }),
    })
    const response = await request('/r')
    expect(response.status).toBe(201)
    expect(response.headers.get('x-one')).toBe('1')
    expect(response.headers.get('x-two')).toBe('2')
    expect(response.headers.get('x-list')).toBe('a, b')
    expect(response.headers.get('vary')).toBe('Accept, Origin')
    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('sends Buffers as binary, keeps a custom content type, and sends empty bodies', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/bin', ({ response }) => response.send(Buffer.from([1, 2, 3])))
        Route.get('/xml', ({ response }) =>
          response.header('content-type', 'application/xml').send('<a/>'),
        )
        Route.get('/none', ({ response }) => response.noContent())
        Route.get('/undefined', () => undefined)
        Route.get('/null', () => null)
      },
    })
    const binary = await request('/bin')
    expect(binary.headers.get('content-type')).toBe('application/octet-stream')
    expect([...new Uint8Array(await binary.arrayBuffer())]).toEqual([1, 2, 3])
    expect((await request('/xml')).headers.get('content-type')).toBe('application/xml')
    const none = await request('/none')
    expect(none.status).toBe(204)
    expect(await none.text()).toBe('')
    const empty = await request('/undefined')
    expect(empty.status).toBe(200)
    expect(empty.headers.get('content-length')).toBe('0')
    expect(await (await request('/null')).text()).toBe('')
  })

  it('pipes streams', async () => {
    const { request } = await serve({
      routes: () =>
        Route.get('/s', ({ response }) => response.stream(Readable.from(['a', 'b', 'c']))),
    })
    expect(await (await request('/s')).text()).toBe('abc')
  })

  it('sends files inline and as downloads', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/file', ({ response }) => response.file(file))
        Route.get('/download', ({ response }) => response.download(file, 'Résumé "final".csv'))
        Route.get('/missing', ({ response }) => response.file(join(dir, 'nope.txt')))
      },
    })
    const inline = await request('/file')
    expect(inline.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(inline.headers.get('content-length')).toBe('8')
    expect(inline.headers.get('content-disposition')).toBeNull()
    expect(await inline.text()).toBe('a,b\n1,2\n')

    const download = await request('/download')
    expect(download.headers.get('content-disposition')).toBe(
      `attachment; filename="R_sum_ _final_.csv"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22.csv`,
    )
    expect((await request('/missing')).status).toBe(404)
  })

  it('makes safe Content-Disposition values', () => {
    expect(contentDisposition('report.csv')).toBe('attachment; filename="report.csv"')
    expect(contentDisposition('../../etc/passwd')).toBe('attachment; filename="passwd"')
    expect(contentDisposition('a\r\nb.txt')).toBe('attachment; filename="ab.txt"')
    expect(contentDisposition('100%.txt')).toBe(
      `attachment; filename="100_.txt"; filename*=UTF-8''100%25.txt`,
    )
  })
})

describe('redirects', () => {
  it('redirects to paths, named routes and back', async () => {
    const { request, url } = await serve({
      routes: () => {
        Route.get('/posts/{post}', () => '').name('posts.show')
        Route.get('/to', ({ response }) => response.redirect('/dashboard'))
        Route.get('/relative', ({ response }) => response.redirect().to('home', 301))
        Route.get('/named', ({ response }) => response.redirect().route('posts.show', { post: 5 }))
        Route.get('/back', ({ response }) => response.redirect().back())
        Route.get('/away', ({ response }) => response.redirect().away('https://example.com/x'))
        Route.get('/refresh', ({ response }) => response.redirect().refresh())
      },
    })
    const get = (path: string, headers: Record<string, string> = {}) =>
      request(path, { redirect: 'manual', headers })
    expect((await get('/to')).headers.get('location')).toBe('/dashboard')
    const relative = await get('/relative')
    expect(relative.status).toBe(301)
    expect(relative.headers.get('location')).toBe('/home')
    expect((await get('/named')).headers.get('location')).toBe(`${url}/posts/5`)
    expect((await get('/back', { referer: `${url}/previous?x=1` })).headers.get('location')).toBe(
      `${url}/previous?x=1`,
    )
    expect((await get('/away')).headers.get('location')).toBe('https://example.com/x')
    expect((await get('/refresh?a=1')).headers.get('location')).toBe(`${url}/refresh?a=1`)
  })

  it('never redirects back to another site', async () => {
    const { request } = await serve({
      routes: () => Route.get('/back', ({ response }) => response.redirect().back()),
    })
    for (const referer of ['https://evil.example/phish', 'http://127.0.0.1.evil.example/']) {
      const response = await request('/back', { redirect: 'manual', headers: { referer } })
      expect(response.headers.get('location')).toBe('/')
    }
  })

  it.each([
    'https://evil.example/',
    '//evil.example/',
    '/\\evil.example/',
    '\\\\evil.example/',
    '\\evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
  ])('refuses to redirect().to(%j) with E_UNSAFE_REDIRECT', async (target) => {
    const { request } = await serve({
      routes: () =>
        Route.get('/go', ({ request, response }) =>
          response.redirect().to(String(request.query('to'))),
        ),
    })
    const response = await request(`/go?to=${encodeURIComponent(target)}`, {
      redirect: 'manual',
      headers: { accept: 'application/json' },
    })
    expect(response.status).toBe(500)
    expect(response.headers.get('location')).toBeNull()
  })
})

describe('abort', () => {
  it('stops the request with an HTTP error', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get('/404', () => abort(404))
        Route.get('/403', () => abort(403, 'You cannot edit this post.'))
        Route.get('/if', ({ request }) => {
          abortIf(request.query('fail'), 422)
          abortUnless(request.query('ok'), 401, undefined, { 'www-authenticate': 'Bearer' })
          return 'passed'
        })
      },
    })
    const json = { headers: { accept: 'application/json' } }
    expect(await (await request('/404', json)).json()).toEqual({
      message: 'Not Found',
      code: 'E_ROUTE_NOT_FOUND',
    })
    const forbidden = await request('/403', json)
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toEqual({ message: 'You cannot edit this post.' })
    expect((await request('/if?fail=1&ok=1')).status).toBe(422)
    const unauthorized = await request('/if')
    expect(unauthorized.status).toBe(401)
    expect(unauthorized.headers.get('www-authenticate')).toBe('Bearer')
    expect(await (await request('/if?ok=1')).text()).toBe('passed')
  })

  it('keeps the status of HttpException subclasses', () => {
    const error = new HttpException(418)
    expect(error.status).toBe(418)
    expect(error.message).toBe("I'm a Teapot")
  })
})

describe('Responsable', () => {
  it('lets a returned object write its own response, or return one to send', async () => {
    const page = { toResponse: ({ response }: HttpContext) => response.status(201).send('made') }
    const value = { toResponse: () => ({ toResponse: () => ({ ok: true }) }) }
    const { request } = await serve({
      routes: () => {
        Route.get('/page', () => page)
        Route.get('/value', () => value)
      },
    })
    const made = await request('/page')
    expect(made.status).toBe(201)
    expect(await made.text()).toBe('made')
    expect(await (await request('/value')).json()).toEqual({ ok: true })
  })
})

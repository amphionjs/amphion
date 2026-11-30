import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type HttpContext, Route, type UploadedFile } from '../src/index.ts'
import { serve } from './helpers.ts'

const json = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

const form = (body: string, method = 'POST'): RequestInit => ({
  method,
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body,
})

/** Echoes what a request method returns, as JSON. */
function echo(pick: (ctx: HttpContext) => unknown) {
  return (ctx: HttpContext) => ({ value: pick(ctx) ?? null })
}

async function value(response: globalThis.Response): Promise<unknown> {
  return ((await response.json()) as { value: unknown }).value
}

describe('input', () => {
  it('merges the query string and the body, the body winning', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/in',
          echo(({ request }) => request.input()),
        ),
    })
    const response = await request('/in?page=2&name=query', json({ name: 'body', tags: ['a'] }))
    expect(await value(response)).toEqual({ page: '2', name: 'body', tags: ['a'] })
  })

  it('reads nested query strings and form fields with dot paths', async () => {
    const { request } = await serve({
      routes: () => {
        Route.get(
          '/q',
          echo(({ request }) => [request.query('filter.status'), request.input('filter.tags')]),
        )
        Route.post(
          '/f',
          echo(({ request }) => [
            request.input('user.address.city'),
            request.input('missing', 'x'),
          ]),
        )
      },
    })
    expect(
      await value(await request('/q?filter[status]=open&filter[tags][]=a&filter[tags][]=b')),
    ).toEqual(['open', ['a', 'b']])
    expect(await value(await request('/f', form('user[address][city]=Paris')))).toEqual([
      'Paris',
      'x',
    ])
  })

  it('has only, except, has, filled, missing, boolean and integer', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/in',
          echo(({ request }) => ({
            only: request.only('a', 'nested.b'),
            except: request.except(['a', 'nested']),
            has: [request.has('a', 'empty'), request.has('nope'), request.hasAny('nope', 'a')],
            filled: [request.filled('a'), request.filled('empty'), request.filled('blank')],
            missing: request.missing('nope'),
            boolean: [request.boolean('on'), request.boolean('a'), request.boolean('nope', true)],
            integer: [request.integer('count'), request.integer('a', -1)],
          })),
        ),
    })
    const response = await request(
      '/in',
      json({
        a: 'x',
        empty: '',
        blank: '  ',
        nested: { b: 1, c: 2 },
        on: 'yes',
        count: '42',
        z: true,
      }),
    )
    expect(await value(response)).toEqual({
      only: { a: 'x', nested: { b: 1 } },
      except: { empty: null, blank: null, on: 'yes', count: '42', z: true },
      has: [true, false, true],
      filled: [true, false, false],
      missing: true,
      boolean: [true, false, true],
      integer: [42, -1],
    })
  })

  it('trims strings and turns empty strings into null, but never touches passwords', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/in',
          echo(({ request }) => [request.input(), request.query(), request.getContent()]),
        ),
    })
    const response = await request('/in?q=%20term%20&empty=', {
      ...json({
        name: '  Ann  ',
        note: '   ',
        password: ' secret ',
        user: { password_confirmation: ' secret ', city: ' Paris ' },
        tags: [' a ', ''],
      }),
    })
    const [input, query, raw] = (await value(response)) as [
      Record<string, unknown>,
      unknown,
      string,
    ]
    expect(input).toMatchObject({
      name: 'Ann',
      note: null,
      password: ' secret ',
      user: { password_confirmation: ' secret ', city: 'Paris' },
      tags: ['a', null],
      q: 'term',
      empty: null,
    })
    expect(query).toEqual({ q: 'term', empty: null })
    expect(JSON.parse(raw)).toMatchObject({ name: '  Ann  ' })
  })

  it('can turn input clean-up off', async () => {
    const { request } = await serve({
      config: { http: { input: { trimStrings: false, convertEmptyStringsToNull: false } } },
      routes: () =>
        Route.post(
          '/in',
          echo(({ request }) => request.input()),
        ),
    })
    expect(await value(await request('/in', json({ a: ' x ', b: '' })))).toEqual({
      a: ' x ',
      b: '',
    })
  })

  it('keeps the raw text of JSON bodies for signature checks', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/hook',
          echo(({ request }) => request.getContent()),
        ),
    })
    expect(await value(await request('/hook', { ...json({}), body: '{"a": 1}' }))).toBe('{"a": 1}')
  })

  it('reads text bodies as a string', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/text',
          echo(({ request }) => request.body()),
        ),
    })
    const response = await request('/text', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hi',
    })
    expect(await value(response)).toBe('hi')
  })

  it('does not read bodies of other types, and skips GET bodies', async () => {
    const { request } = await serve({
      routes: () => {
        Route.post(
          '/bin',
          echo(({ request }) => [request.bodyLoaded(), request.input()]),
        )
        Route.get(
          '/get',
          echo(({ request }) => request.bodyLoaded()),
        )
      },
    })
    const binary = await request('/bin', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from([1, 2, 3]),
    })
    expect(await value(binary)).toEqual([true, {}])
    expect(await value(await request('/get'))).toBe(false)
  })

  it('leaves the body unread on routes without body parsing', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post('/stream', async ({ request }) => {
          let size = 0
          for await (const chunk of request.stream()) size += (chunk as Buffer).length
          return { size, loaded: request.bodyLoaded() }
        }).withoutBodyParsing(),
    })
    const response = await request('/stream', json({ data: 'x'.repeat(5000) }))
    expect(await response.json()).toEqual({ size: 5011, loaded: false })
  })
})

describe('body limits and errors', () => {
  it('rejects bad JSON with 400 E_INVALID_JSON', async () => {
    const { request } = await serve({ routes: () => Route.post('/in', () => 'ok') })
    const response = await request('/in', {
      ...json({}),
      body: '{"a":',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      message: 'The JSON body is invalid.',
      code: 'E_INVALID_JSON',
    })
  })

  it('refuses prototype poisoning in JSON', async () => {
    const { request } = await serve({ routes: () => Route.post('/in', () => 'ok') })
    const proto = await request('/in', { ...json({}), body: '{"__proto__": {"admin": true}}' })
    expect(proto.status).toBe(400)
    const ctor = await request('/in', {
      ...json({}),
      body: '{"constructor": {"prototype": {"admin": true}}}',
    })
    expect(ctor.status).toBe(400)
    expect(({} as { admin?: boolean }).admin).toBeUndefined()
  })

  it('does not pollute prototypes through form fields', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post(
          '/in',
          echo(({ request }) => request.input()),
        ),
    })
    const response = await request(
      '/in',
      form('__proto__[admin]=1&constructor[prototype][admin]=1&ok=1'),
    )
    expect(response.status).toBe(200)
    expect(({} as { admin?: string }).admin).toBeUndefined()
  })

  it('answers 413 when a body is larger than its limit', async () => {
    const { request } = await serve({
      config: { http: { body: { json: { limit: '1kb' }, form: { limit: 100 } } } },
      routes: () => Route.post('/in', () => 'ok'),
    })
    // Slightly over the limit: the rest is drained, so the connection can stay open.
    const big = await request('/in', json({ data: 'x'.repeat(2000) }))
    expect(big.status).toBe(413)
    expect(await big.text()).toContain('413 Payload Too Large')
    expect(big.headers.get('connection')).not.toBe('close')
    expect((await request('/in', form(`a=${'x'.repeat(200)}`))).status).toBe(413)
    expect((await request('/in', json({ small: true }))).status).toBe(200)
  })

  it('closes the connection when a body is far over its limit', async () => {
    const { raw } = await serve({
      config: { http: { body: { json: { limit: 100 } } } },
      routes: () => Route.post('/in', () => 'ok'),
    })
    // Only the headers are sent: the server must answer without waiting for 1 MB of body.
    const response = await raw('/in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(1024 * 1024) },
    })
    expect(response.status).toBe(413)
    expect(response.headers.connection).toBe('close')
  })

  it('counts streamed bodies without a Content-Length', async () => {
    const { request } = await serve({
      config: { http: { body: { json: { limit: 100 } } } },
      routes: () => Route.post('/in', () => 'ok'),
    })
    const chunks = ['{"data":"', 'x'.repeat(200), '"}']
    const body = new ReadableStream({
      pull(controller) {
        const chunk = chunks.shift()
        if (chunk === undefined) controller.close()
        else controller.enqueue(new TextEncoder().encode(chunk))
      },
    })
    const response = await request('/in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit)
    expect(response.status).toBe(413)
  })

  it('rejects too many form fields or too deep nesting', async () => {
    const { request } = await serve({
      config: { http: { body: { form: { parameterLimit: 3, depth: 2 } } } },
      routes: () => Route.post('/in', () => 'ok'),
    })
    expect((await request('/in', form('a=1&b=2&c=3&d=4'))).status).toBe(400)
    expect((await request('/in', form('a[b][c][d]=1'))).status).toBe(400)
    expect((await request('/in', form('a[b]=1&c=2'))).status).toBe(200)
  })

  it('refuses compressed bodies and other charsets with 415', async () => {
    const { request } = await serve({ routes: () => Route.post('/in', () => 'ok') })
    const gzip = await request('/in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
      body: '{}',
    })
    expect(gzip.status).toBe(415)
    const latin = await request('/in', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=latin1' },
      body: '{}',
    })
    expect(latin.status).toBe(415)
  })
})

describe('uploads', () => {
  let target: string | undefined

  afterEach(() => {
    if (target) rmSync(target, { recursive: true, force: true })
    target = undefined
  })

  it('stores files in temporary files, nests fields, and deletes what was not moved', async () => {
    target = mkdtempSync(join(tmpdir(), 'amphion-uploads-'))
    const dir = target
    let tmpPaths: string[] = []
    const { request } = await serve({
      routes: () =>
        Route.post('/upload', async ({ request }) => {
          const avatar = request.file('avatar') as UploadedFile
          const photos = request.file('photos') as UploadedFile[]
          tmpPaths = [avatar.path, ...photos.map((photo) => photo.path)]
          const kept = await avatar.move(dir, '../../escape.txt')
          return {
            name: request.input('name'),
            nested: request.input('profile.city'),
            avatar: {
              client: avatar.clientName,
              type: avatar.type,
              size: avatar.size,
              ext: avatar.clientExtension(),
            },
            photos: photos.map((photo) => photo.clientName),
            kept,
            hasFile: [
              request.hasFile('avatar'),
              request.hasFile('photos'),
              request.hasFile('nope'),
            ],
            all: Object.keys(request.all()).sort(),
          }
        }),
    })
    const body = new FormData()
    body.append('name', 'Ann')
    body.append('profile[city]', 'Paris')
    body.append('avatar', new Blob(['hello'], { type: 'text/plain' }), 'me.TXT')
    body.append('photos[]', new Blob(['one']), 'one.jpg')
    body.append('photos[]', new Blob(['two']), 'two.jpg')
    body.append('empty', new Blob([]), '')

    const response = await request('/upload', { method: 'POST', body })
    const result = (await response.json()) as Record<string, unknown>
    expect(result).toMatchObject({
      name: 'Ann',
      nested: 'Paris',
      avatar: { client: 'me.TXT', type: 'text/plain', size: 5, ext: 'txt' },
      photos: ['one.jpg', 'two.jpg'],
      kept: join(dir, 'escape.txt'),
      hasFile: [true, true, false],
      all: ['avatar', 'name', 'photos', 'profile'],
    })
    expect(readFileSync(join(dir, 'escape.txt'), 'utf8')).toBe('hello')
    // The files that were not moved are deleted once the response is done.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(tmpPaths.slice(1).some((path) => existsSync(path))).toBe(false)
  })

  it('keeps files of one field in the order they were sent', async () => {
    const { request } = await serve({
      routes: () =>
        Route.post('/upload', ({ request }) =>
          (request.file('photos') as UploadedFile[]).map((photo) => photo.clientName),
        ),
    })
    const body = new FormData()
    // The first file is much larger, so its write usually finishes last.
    body.append('photos[]', new Blob(['x'.repeat(2_000_000)]), '0.jpg')
    for (let index = 1; index < 8; index++)
      body.append('photos[]', new Blob([`${index}`]), `${index}.jpg`)
    const response = await request('/upload', { method: 'POST', body })
    expect(await response.json()).toEqual([
      '0.jpg',
      '1.jpg',
      '2.jpg',
      '3.jpg',
      '4.jpg',
      '5.jpg',
      '6.jpg',
      '7.jpg',
    ])
  })

  it('answers 413 for files over the limit and too many files', async () => {
    const { request } = await serve({
      config: { http: { body: { multipart: { maxFileSize: 10, maxFiles: 1 } } } },
      routes: () => Route.post('/upload', () => 'ok'),
    })
    const big = new FormData()
    big.append('file', new Blob(['x'.repeat(100)]), 'big.bin')
    expect((await request('/upload', { method: 'POST', body: big })).status).toBe(413)

    const many = new FormData()
    many.append('a', new Blob(['1']), 'a.bin')
    many.append('b', new Blob(['2']), 'b.bin')
    expect((await request('/upload', { method: 'POST', body: many })).status).toBe(413)
  })

  it('answers 413 when the whole multipart body is too large', async () => {
    const { request } = await serve({
      config: { http: { body: { multipart: { limit: 200 } } } },
      routes: () => Route.post('/upload', () => 'ok'),
    })
    const body = new FormData()
    body.append('field', 'x'.repeat(500))
    expect((await request('/upload', { method: 'POST', body })).status).toBe(413)
  })

  it('rejects a broken multipart body with 400', async () => {
    const { request } = await serve({ routes: () => Route.post('/upload', () => 'ok') })
    const response = await request('/upload', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data' },
      body: 'no boundary',
    })
    expect(response.status).toBe(400)
  })
})

describe('method spoofing', () => {
  it('turns POST forms with _method into PUT, PATCH or DELETE', async () => {
    const { request } = await serve({
      routes: () => {
        Route.put(
          '/posts/{id}',
          echo(({ request }) => [request.method(), request.input('title')]),
        )
        Route.delete(
          '/posts/{id}',
          echo(({ request }) => request.method()),
        )
        Route.post(
          '/posts/{id}',
          echo(() => 'post'),
        )
      },
    })
    expect(await value(await request('/posts/1', form('_method=PUT&title=New')))).toEqual([
      'PUT',
      'New',
    ])
    expect(await value(await request('/posts/1', form('_method=delete')))).toBe('DELETE')
    expect(await value(await request('/posts/1', form('_method=GET')))).toBe('post')
    expect(
      await value(
        await request('/posts/1', {
          method: 'POST',
          headers: { 'x-http-method-override': 'DELETE' },
        }),
      ),
    ).toBe('DELETE')
  })
})

describe('URL, headers and negotiation', () => {
  it('describes the URL like Laravel', async () => {
    const { request, url } = await serve({
      routes: () => {
        Route.get(
          '/',
          echo(({ request }) => request.path()),
        )
        Route.get(
          '/admin/users/{id}',
          echo(({ request }) => ({
            path: request.path(),
            url: request.url(),
            fullUrl: request.fullUrl(),
            is: [request.is('admin/*'), request.is('/admin/users/*'), request.is('users/*')],
            routeIs: [request.routeIs('admin.*'), request.routeIs('users.*')],
            method: request.method(),
            isMethod: request.isMethod('get'),
          })),
        ).name('admin.users.show')
      },
    })
    expect(await value(await request('/'))).toBe('/')
    expect(await value(await request('/admin/users/1?tab=a'))).toEqual({
      path: 'admin/users/1',
      url: `${url}/admin/users/1`,
      fullUrl: `${url}/admin/users/1?tab=a`,
      is: [true, true, false],
      routeIs: [true, false],
      method: 'GET',
      isMethod: true,
    })
  })

  it('reads headers and bearer tokens', async () => {
    const { request } = await serve({
      routes: () =>
        Route.get(
          '/h',
          echo(({ request }) => [
            request.header('X-Custom'),
            request.header('x-missing', 'fallback'),
            request.hasHeader('x-custom'),
            request.bearerToken(),
            request.userAgent(),
          ]),
        ),
    })
    const response = await request('/h', {
      headers: { 'x-custom': 'yes', authorization: 'Bearer abc.def', 'user-agent': 'test' },
    })
    expect(await value(response)).toEqual(['yes', 'fallback', true, 'abc.def', 'test'])
  })

  it('negotiates content types', async () => {
    const { request } = await serve({
      routes: () =>
        Route.get(
          '/n',
          echo(({ request }) => ({
            wantsJson: request.wantsJson(),
            expectsJson: request.expectsJson(),
            acceptsHtml: request.acceptsHtml(),
            prefers: request.prefers(['text/html', 'application/json']),
            ajax: request.ajax(),
          })),
        ),
    })
    expect(await value(await request('/n', { headers: { accept: 'application/json' } }))).toEqual({
      wantsJson: true,
      expectsJson: true,
      acceptsHtml: false,
      prefers: 'application/json',
      ajax: false,
    })
    expect(
      await value(
        await request('/n', { headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } }),
      ),
    ).toMatchObject({
      wantsJson: false,
      expectsJson: false,
      acceptsHtml: true,
      prefers: 'text/html',
    })
    expect(
      await value(
        await request('/n', { headers: { accept: '*/*', 'x-requested-with': 'XMLHttpRequest' } }),
      ),
    ).toMatchObject({ expectsJson: true, ajax: true })
  })
})

describe('proxies', () => {
  const routes = () =>
    Route.get(
      '/who',
      echo(({ request, id }) => ({
        ip: request.ip(),
        ips: request.ips(),
        secure: request.secure(),
        scheme: request.scheme(),
        host: request.host(),
        httpHost: request.httpHost(),
        id,
      })),
    )
  const forwarded = {
    'x-forwarded-for': '203.0.113.9, 10.0.0.2',
    'x-forwarded-proto': 'https',
    'x-forwarded-host': 'shop.example.com',
    'x-request-id': 'from-proxy-123',
    host: 'internal:8080',
  }

  it('ignores X-Forwarded-* headers by default', async () => {
    const { raw } = await serve({ routes })
    const response = await raw('/who', { headers: forwarded })
    const result = (JSON.parse(response.body) as { value: Record<string, unknown> }).value
    expect(result).toMatchObject({
      ip: '127.0.0.1',
      ips: ['127.0.0.1'],
      secure: false,
      host: 'internal',
      httpHost: 'internal:8080',
    })
    expect(result.id).not.toBe('from-proxy-123')
    expect(response.headers['x-request-id']).toBe(result.id)
  })

  it('trusts listed proxies, walking X-Forwarded-For from the right', async () => {
    const { raw } = await serve({
      routes,
      config: { http: { trustProxy: 'loopback, 10.0.0.0/8' } },
    })
    const response = await raw('/who', { headers: forwarded })
    expect((JSON.parse(response.body) as { value: unknown }).value).toMatchObject({
      ip: '203.0.113.9',
      ips: ['203.0.113.9', '10.0.0.2', '127.0.0.1'],
      secure: true,
      scheme: 'https',
      host: 'shop.example.com',
      id: 'from-proxy-123',
    })
  })

  it('stops at the first untrusted address', async () => {
    const { raw } = await serve({ routes, config: { http: { trustProxy: ['127.0.0.1'] } } })
    const response = await raw('/who', { headers: forwarded })
    expect((JSON.parse(response.body) as { value: unknown }).value).toMatchObject({
      ip: '10.0.0.2',
    })
  })

  it('trusts a number of hops', async () => {
    const { raw } = await serve({ routes, config: { http: { trustProxy: 1 } } })
    const response = await raw('/who', { headers: forwarded })
    expect((JSON.parse(response.body) as { value: unknown }).value).toMatchObject({
      ip: '10.0.0.2',
    })
  })
})

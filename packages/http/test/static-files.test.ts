import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServeStaticFiles } from '../src/index.ts'
import { serve } from './helpers.ts'

let base: string
let root: string

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'amphion-static-'))
  root = join(base, 'public')
  mkdirSync(join(root, 'build', 'assets'), { recursive: true })
  mkdirSync(join(root, 'docs.d'))
  writeFileSync(join(root, 'robots.txt'), 'User-agent: *\n')
  writeFileSync(join(root, 'build', 'assets', 'app-4f2a.js'), 'console.log(1)\n')
  writeFileSync(join(root, '.env'), 'APP_KEY=secret\n')
  writeFileSync(join(base, 'outside.txt'), 'outside the public folder\n')
  symlinkSync(join(base, 'outside.txt'), join(root, 'escape.txt'))
  writeFileSync(join(base, 'inside.txt'), 'x')
  mkdirSync(join(root, '.well-known', '.private'), { recursive: true })
  writeFileSync(join(root, '.well-known', 'security.txt'), 'Contact: mailto:security@example.com\n')
  writeFileSync(join(root, '.well-known', '.private', 'key.txt'), 'secret')
  mkdirSync(join(root, 'docs.d', '.well-known'))
  writeFileSync(join(root, 'docs.d', '.well-known', 'x.txt'), 'secret')
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'assets', 'app-9f1c.js'), '1')
})

afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

function app(config: Record<string, unknown> = {}) {
  return serve({
    config: { http: { static: { root }, ...config } },
    routes: (router) => {
      router.get('/dashboard', () => 'dashboard')
      router.get('/{file}', ({ params }) => `route ${String(params.file)}`)
      router.post('/robots.txt', () => 'posted')
    },
  })
}

describe('ServeStaticFiles', () => {
  it('serves a file from public/ with its type, an ETag and the security headers', async () => {
    const server = await app()
    const response = await server.request('/robots.txt')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('User-agent: *\n')
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('etag')).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/)
    expect(response.headers.get('last-modified')).not.toBeNull()
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cache-control')).toBeNull()
  })

  it('caches files under /build/ for a year', async () => {
    const server = await app()
    const response = await server.request('/build/assets/app-4f2a.js')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('answers 304 to a matching If-None-Match or If-Modified-Since', async () => {
    const server = await app()
    const first = await server.request('/robots.txt')
    const etag = String(first.headers.get('etag'))
    const byTag = await server.request('/robots.txt', { headers: { 'if-none-match': etag } })
    expect(byTag.status).toBe(304)
    expect(await byTag.text()).toBe('')
    const strong = etag.replace(/^W\//, '')
    expect(
      (await server.request('/robots.txt', { headers: { 'if-none-match': strong } })).status,
    ).toBe(304)
    const since = String(first.headers.get('last-modified'))
    const byDate = await server.request('/robots.txt', { headers: { 'if-modified-since': since } })
    expect(byDate.status).toBe(304)
    const other = await server.request('/robots.txt', { headers: { 'if-none-match': '"nope"' } })
    expect(other.status).toBe(200)
  })

  it('answers HEAD with the headers and no body', async () => {
    const server = await app()
    const response = await server.raw('/robots.txt', { method: 'HEAD' })
    expect(response.status).toBe(200)
    expect(response.headers['content-length']).toBe('14')
    expect(response.body).toBe('')
  })

  it('passes other methods and unknown files to the router', async () => {
    const server = await app()
    expect(await (await server.request('/robots.txt', { method: 'POST' })).text()).toBe('posted')
    expect(await (await server.request('/missing.txt')).text()).toBe('route missing.txt')
    expect(await (await server.request('/dashboard')).text()).toBe('dashboard')
    // A folder is not a file.
    expect(await (await server.request('/docs.d')).text()).toBe('route docs.d')
  })

  it('never serves dotfiles, parent folders, encoded separators or symlinks out of public/', async () => {
    const server = await app()
    for (const path of [
      '/.env',
      '/%2eenv',
      '/../inside.txt',
      '/%2e%2e/inside.txt',
      '/build/..%2f..%2finside.txt',
      '/build%5c..%5c..%5cinside.txt',
      '/robots.txt%00.js',
      '/escape.txt',
      '/%E0%A4%A.txt',
    ]) {
      const response = await server.raw(path)
      expect(response.body, path).not.toContain('secret')
      expect(response.body, path).not.toContain('outside the public folder')
      expect(response.body, path).not.toBe('x')
    }
  })

  it('serves nothing with static: false', async () => {
    const server = await serve({
      config: { http: { static: false } },
      routes: (router) => router.get('/{file}', () => 'route'),
    })
    expect(await (await server.request('/robots.txt')).text()).toBe('route')
    expect(server.app.make(ServeStaticFiles)).toBeInstanceOf(ServeStaticFiles)
  })

  it('serves /.well-known/ (found by the review), and no other dot folder', async () => {
    const server = await app()
    const security = await server.request('/.well-known/security.txt')
    expect(security.status).toBe(200)
    expect(await security.text()).toContain('Contact:')
    for (const path of ['/.well-known/.private/key.txt', '/docs.d/.well-known/x.txt']) {
      expect((await server.raw(path)).body, path).not.toContain('secret')
    }
  })

  it('caches the folders in static.immutable for a year (found by the review)', async () => {
    const server = await app({ static: { root, immutable: ['assets'] } })
    const custom = await server.request('/assets/app-9f1c.js')
    expect(custom.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const build = await server.request('/build/assets/app-4f2a.js')
    expect(build.headers.get('cache-control')).toBeNull()
  })
})

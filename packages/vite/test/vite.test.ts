import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, type Server as NodeServer } from 'node:http'
import { createServer as createNetServer, type Server as NetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Container } from '@amphion/core'
import { HttpServer, HttpServiceProvider, Route } from '@amphion/http'
import { build, createServer, type ViteDevServer } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import { Vite, ViteManifestException, ViteServiceProvider } from '../src/index.ts'
import amphion from '../src/plugin.ts'

const dirs: string[] = []
const apps: Application[] = []
const closers: (() => Promise<unknown>)[] = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'amphion-vite-'))
  dirs.push(dir)
  return dir
}

const MANIFEST = {
  'resources/js/app.tsx': {
    file: 'assets/app-AAAA.js',
    src: 'resources/js/app.tsx',
    isEntry: true,
    imports: ['_vendor-BBBB.js'],
    css: ['assets/app-CCCC.css'],
  },
  '_vendor-BBBB.js': { file: 'assets/vendor-BBBB.js', css: ['assets/vendor-DDDD.css'] },
  'resources/css/extra.css': {
    file: 'assets/extra-EEEE.css',
    src: 'resources/css/extra.css',
    isEntry: true,
  },
  'resources/images/logo.png': { file: 'assets/logo-FFFF.png', src: 'resources/images/logo.png' },
}

function appWithBuild(): string {
  const dir = tempDir()
  mkdirSync(join(dir, 'public', 'build'), { recursive: true })
  writeFileSync(join(dir, 'public', 'build', 'manifest.json'), JSON.stringify(MANIFEST))
  return dir
}

describe('Vite tags', () => {
  it('print the built files, their CSS and preloads from the manifest', () => {
    const vite = new Vite({ publicPath: join(appWithBuild(), 'public') })
    expect(vite.tags(['resources/js/app.tsx', 'resources/css/extra.css']).value).toBe(
      '<link rel="stylesheet" href="/build/assets/app-CCCC.css">' +
        '<link rel="stylesheet" href="/build/assets/vendor-DDDD.css">' +
        '<link rel="stylesheet" href="/build/assets/extra-EEEE.css">' +
        '<link rel="modulepreload" href="/build/assets/vendor-BBBB.js">' +
        '<script type="module" src="/build/assets/app-AAAA.js"></script>',
    )
    expect(vite.asset('resources/images/logo.png')).toBe('/build/assets/logo-FFFF.png')
    expect(vite.reactRefresh().value).toBe('')
    expect(vite.manifestHash()).toMatch(/^[0-9a-f]{32}$/)
    expect(vite.cspSources()).toBeUndefined()
  })

  it('point at the dev server while the hot file exists', () => {
    const dir = appWithBuild()
    writeFileSync(join(dir, 'public', 'hot'), 'http://localhost:5173\n')
    const vite = new Vite({ publicPath: join(dir, 'public') })
    expect(vite.tags('resources/js/app.tsx').value).toBe(
      '<script type="module" src="http://localhost:5173/@vite/client"></script>' +
        '<script type="module" src="http://localhost:5173/resources/js/app.tsx"></script>',
    )
    expect(vite.reactRefresh().value).toContain(
      'import RefreshRuntime from "http://localhost:5173/@react-refresh"',
    )
    expect(vite.asset('resources/images/logo.png')).toBe(
      'http://localhost:5173/resources/images/logo.png',
    )
    expect(vite.manifestHash()).toBeUndefined()
    expect(vite.cspSources()).toEqual({
      'script-src': ['http://localhost:5173'],
      'style-src': ['http://localhost:5173'],
      'img-src': ['http://localhost:5173', 'data:'],
      'font-src': ['http://localhost:5173'],
      'connect-src': ['http://localhost:5173', 'ws://localhost:5173'],
    })
  })

  it('escape what the hot file says', () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'public'))
    writeFileSync(join(dir, 'public', 'hot'), 'http://x"><script>alert(1)</script>')
    const vite = new Vite({ publicPath: join(dir, 'public') })
    expect(vite.tags('a.js').value).not.toContain('<script>alert')
    expect(vite.reactRefresh().value).not.toContain('</script>alert')
    expect(vite.cspSources()).toBeUndefined()
  })

  it('print nothing after withoutVite(), as in tests', () => {
    const dir = tempDir()
    const vite = new Vite({ publicPath: join(dir, 'public') }).withoutVite()
    expect(vite.tags('resources/js/app.tsx').value).toBe('')
    expect(vite.reactRefresh().value).toBe('')
    expect(vite.asset('resources/images/logo.png')).toBe('resources/images/logo.png')
    expect(vite.manifestHash()).toBeUndefined()
    expect(() => vite.withVite().tags('x.js')).toThrow(ViteManifestException)
  })

  it('throw E_VITE_MANIFEST_MISSING without a build or for an unknown entry', () => {
    const dir = tempDir()
    expect(() => new Vite({ publicPath: join(dir, 'public') }).tags('x.js')).toThrow(
      ViteManifestException,
    )
    const built = new Vite({ publicPath: join(appWithBuild(), 'public') })
    expect(() => built.tags('resources/js/missing.tsx')).toThrow(
      /Unable to locate file in Vite manifest/,
    )
  })

  it('carry the nonce in a request, and the dev server is allowed by the policy', async () => {
    const dir = appWithBuild()
    writeFileSync(join(dir, 'public', 'hot'), 'http://localhost:5173')
    const app = Application.configure({ basePath: dir })
      .withProviders([HttpServiceProvider, ViteServiceProvider])
      .withEnvironment('testing')
      .withRouting({
        web: () => {
          Route.get('/', () => {
            const vite = app.make(Vite)
            return `${vite.reactRefresh().value}${vite.tags('resources/js/app.tsx').value}`
          })
        },
      })
      .create()
    apps.push(app)
    await app.boot()
    const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
    const response = await fetch(`http://127.0.0.1:${port}/`)
    const page = await response.text()
    const policy = String(response.headers.get('content-security-policy'))
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1] ?? 'none'
    expect(page).toContain(`<meta property="csp-nonce" nonce="${nonce}">`)
    expect(page.match(new RegExp(`nonce="${nonce.replace(/[+/]/g, '\\$&')}"`, 'g'))).toHaveLength(4)
    expect(policy).toContain(`script-src 'self' http://localhost:5173 'nonce-${nonce}'`)
    expect(policy).toContain("connect-src 'self' http://localhost:5173 ws://localhost:5173")
  })
})

describe('the Vite plugin', () => {
  function project(): string {
    const dir = tempDir()
    mkdirSync(join(dir, 'resources', 'js'), { recursive: true })
    mkdirSync(join(dir, 'resources', 'css'), { recursive: true })
    mkdirSync(join(dir, 'public'))
    writeFileSync(join(dir, 'public', 'robots.txt'), 'User-agent: *\n')
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
    writeFileSync(join(dir, 'resources', 'css', 'app.css'), 'body { color: red }\n')
    writeFileSync(join(dir, 'resources', 'js', 'dep.js'), 'export const answer = 42\n')
    writeFileSync(
      join(dir, 'resources', 'js', 'app.js'),
      "import '../css/app.css'\nimport { answer } from './dep.js'\nconsole.log(answer)\n",
    )
    writeFileSync(
      join(dir, 'resources', 'js', 'ssr.js'),
      "import { answer } from './dep.js'\nexport default (page) => ({ head: [], body: '<div>' + page.component + ' ' + answer + '</div>' })\n",
    )
    return dir
  }

  it('builds into public/build with a manifest the server reads, and SSR into bootstrap/ssr', async () => {
    const dir = project()
    const plugin = () => amphion({ input: 'resources/js/app.js', ssr: 'resources/js/ssr.js' })
    await build({ root: dir, configFile: false, logLevel: 'silent', plugins: [plugin()] })
    const manifest = JSON.parse(readFileSync(join(dir, 'public/build/manifest.json'), 'utf8'))
    expect(manifest['resources/js/app.js'].file).toMatch(/^assets\/app-[\w-]+\.js$/)
    // public/ is the app's: never copied into the build.
    expect(existsSync(join(dir, 'public/build/robots.txt'))).toBe(false)
    const tags = new Vite({ publicPath: join(dir, 'public') }).tags('resources/js/app.js').value
    expect(tags).toMatch(/<link rel="stylesheet" href="\/build\/assets\/app-[\w-]+\.css">/)
    expect(tags).toMatch(/<script type="module" src="\/build\/assets\/app-[\w-]+\.js"><\/script>/)

    await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      plugins: [plugin()],
      build: { ssr: true },
    })
    const ssr = (await import(join(dir, 'bootstrap/ssr/ssr.js'))) as {
      default: (page: { component: string }) => { body: string }
    }
    expect(ssr.default({ component: 'Home' }).body).toBe('<div>Home 42</div>')
    expect(existsSync(join(dir, 'public/build/manifest.json'))).toBe(true)
  }, 30_000)

  it('writes the hot file while the dev server runs and removes it when it stops', async () => {
    const dir = project()
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      server: { port: 0, host: '127.0.0.1' },
      plugins: [amphion({ input: 'resources/js/app.js', refresh: false })],
    })
    await server.listen()
    const hot = readFileSync(join(dir, 'public/hot'), 'utf8')
    expect(hot).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const source = await (await fetch(`${hot}/resources/js/app.js`)).text()
    expect(source).toContain('dep.js')
    await server.close()
    expect(existsSync(join(dir, 'public/hot'))).toBe(false)
  }, 30_000)

  describe('reloading the browser after server code changes', () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

    async function devServer(refresh?: false): Promise<{
      server: ViteDevServer
      url: string
      reloads: () => number
      change: (file: string) => void
      ready: (app?: string) => Promise<Response>
    }> {
      const dir = project()
      const server = await createServer({
        root: dir,
        configFile: false,
        logLevel: 'silent',
        server: { port: 0, host: '127.0.0.1' },
        plugins: [
          amphion({
            input: 'resources/js/app.js',
            refreshDelay: 20,
            ...(refresh === false ? { refresh } : {}),
          }),
        ],
      })
      await server.listen()
      closers.push(() => server.close())
      let count = 0
      server.ws.send = ((payload: { type: string }) => {
        if (payload.type === 'full-reload') count++
      }) as typeof server.ws.send
      const url = readFileSync(join(dir, 'public/hot'), 'utf8')
      return {
        server,
        url,
        reloads: () => count,
        change: (file) => server.watcher.emit('change', join(dir, file)),
        ready: (app) =>
          fetch(
            `${url}/__amphion/ready${app === undefined ? '' : `?url=${encodeURIComponent(app)}`}`,
            {
              method: 'POST',
            },
          ),
      }
    }

    /** A stand-in for the app: something that accepts connections on a port, or stops. */
    async function fakeApp(port = 0): Promise<{ port: number; stop: () => Promise<void> }> {
      const server: NetServer = createNetServer((socket) => socket.destroy())
      await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
      const stop = () => new Promise<void>((done) => server.close(() => done()))
      closers.push(() => (server.listening ? stop() : Promise.resolve()))
      return { port: (server.address() as { port: number }).port, stop }
    }

    it('waits for a restarting app to listen again, then reloads once', async () => {
      const vite = await devServer()
      const app = await fakeApp()
      expect((await vite.ready(`http://127.0.0.1:${app.port}`)).status).toBe(204)
      expect(vite.reloads()).toBe(1)

      // `node --watch` stops the app and starts it again: the old code reloaded 300 ms after the
      // change, into a server that was not there.
      await app.stop()
      vite.change('lang/en/ui.json')
      await wait(300)
      expect(vite.reloads()).toBe(1)

      await fakeApp(app.port)
      await vite.ready(`http://127.0.0.1:${app.port}`)
      expect(vite.reloads()).toBe(2)
      await wait(200)
      expect(vite.reloads()).toBe(2)
    })

    it('reloads after a change the app does not restart for, once it answers', async () => {
      const vite = await devServer()
      const app = await fakeApp()
      await vite.ready(`http://localhost:${app.port}`)
      vite.change('lang/de/ui.json')
      vite.change('routes/web.ts')
      await wait(200)
      expect(vite.reloads()).toBe(2)
    })

    it('ignores files outside the watched folders, other methods and apps on other hosts', async () => {
      const vite = await devServer()
      vite.change('resources/js/app.js')
      expect((await fetch(`${vite.url}/__amphion/ready`)).status).toBe(405)
      // Never connects to an address the call names unless it is local: reloads without waiting.
      await vite.ready('http://example.com:80')
      expect(vite.reloads()).toBe(1)
      vite.change('app/Models/User.ts')
      await wait(200)
      expect(vite.reloads()).toBe(2)
    })

    it('never reloads with refresh: false', async () => {
      const vite = await devServer(false)
      expect((await vite.ready()).status).toBe(204)
      vite.change('routes/web.ts')
      await wait(100)
      expect(vite.reloads()).toBe(0)
    })
  })
})

describe('ViteServiceProvider', () => {
  async function listen(environment: string): Promise<{ calls: string[]; port: number }> {
    const calls: string[] = []
    const fake: NodeServer = createHttpServer((request, response) => {
      calls.push(`${request.method} ${request.url}`)
      response.statusCode = 204
      response.end()
    })
    await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
    closers.push(() => new Promise((done) => fake.close(done)))
    const dir = tempDir()
    mkdirSync(join(dir, 'public'))
    const { port: vitePort } = fake.address() as { port: number }
    writeFileSync(join(dir, 'public', 'hot'), `http://127.0.0.1:${vitePort}`)
    const app = Application.configure({ basePath: dir })
      .withProviders([HttpServiceProvider, ViteServiceProvider])
      .withEnvironment(environment)
      .create()
    apps.push(app)
    await app.boot()
    const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
    for (let i = 0; i < 50 && calls.length === 0; i++) await new Promise((r) => setTimeout(r, 10))
    return { calls, port }
  }

  it('tells the dev server when the app listens, so the browser reloads after a restart', async () => {
    const { calls, port } = await listen('local')
    expect(calls).toEqual([
      `POST /__amphion/ready?url=${encodeURIComponent(`http://127.0.0.1:${port}`)}`,
    ])
  })

  it('stays quiet in tests and in production', async () => {
    expect((await listen('testing')).calls).toEqual([])
    expect((await listen('production')).calls).toEqual([])
  })
})

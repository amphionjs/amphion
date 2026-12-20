// Phase 7 exit criteria: the pages are React components rendered on the server in the app's own
// process (from `vite build --ssr`), served from public/build under a nonce-based Content
// Security Policy, in English and German.

import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Application } from '@amphion/core'
import { Migrator } from '@amphion/database'
import { generateKey } from '@amphion/encryption'
import { HttpServer } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
let app: Application
let base: string
const saved = {
  APP_KEY: process.env.APP_KEY,
  APP_ENV: process.env.APP_ENV,
  DB_CONNECTION: process.env.DB_CONNECTION,
  DB_DATABASE: process.env.DB_DATABASE,
  SESSION_DRIVER: process.env.SESSION_DRIVER,
  INERTIA_SSR: process.env.INERTIA_SSR,
}

/** Runs `vite build` (and `--ssr`) in the playground, as `pnpm --filter playground build` does. */
function viteBuild(...args: string[]): void {
  const vite = join(
    dirname(createRequire(join(root, 'package.json')).resolve('vite/package.json')),
    'bin',
    'vite.js',
  )
  const result = spawnSync(
    process.execPath,
    [vite, 'build', '--configLoader', 'native', '--logLevel', 'error', ...args],
    {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: '--conditions=amphion-source', NODE_ENV: 'production' },
      encoding: 'utf8',
    },
  )
  if (result.status !== 0) throw new Error(`vite build ${args.join(' ')} failed:\n${result.stderr}`)
}

beforeAll(async () => {
  viteBuild()
  viteBuild('--ssr')
  process.env.APP_KEY = generateKey()
  process.env.APP_ENV = 'production'
  process.env.DB_CONNECTION = 'sqlite'
  process.env.DB_DATABASE = ':memory:'
  process.env.SESSION_DRIVER = 'database'
  process.env.INERTIA_SSR = 'true'
  app = (await import('#bootstrap/app.ts')).default
  await app.boot()
  await app.make(Migrator).run()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${port}`
}, 120_000)

afterAll(async () => {
  await app?.terminate()
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('the React pages', () => {
  it('are rendered on the server, in this process, ready to hydrate', async () => {
    const response = await fetch(`${base}/login`)
    const page = await response.text()
    expect(response.status).toBe(200)
    // React's markup inside the root element, which the browser hydrates.
    expect(page).toMatch(/<div data-server-rendered="true" id="app">.*<h1>Log in<\/h1>/s)
    expect(page).toMatch(/<input [^>]*name="email"[^>]*>/)
    // The head from Inertia's <Head>.
    expect(page).toMatch(/<title data-inertia="">Log in · Amphion Playground<\/title>/)
    expect(page).not.toContain('<title>Amphion Playground</title>')
  })

  it('load the built files under a nonce-based policy, with no unsafe-inline', async () => {
    const response = await fetch(`${base}/login`)
    const policy = String(response.headers.get('content-security-policy'))
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1] ?? ''
    expect(nonce).not.toBe('')
    expect(policy).toContain(`script-src 'self' 'nonce-${nonce}'`)
    expect(policy).not.toContain('unsafe')
    const page = await response.text()
    const scripts = [...page.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag)
    expect(scripts.some((tag) => /src="\/build\/assets\/app-[\w-]+\.js"/.test(tag))).toBe(true)
    for (const tag of scripts) {
      if (!tag.includes('type="application/json"')) expect(tag).toContain(`nonce="${nonce}"`)
    }
    expect(page).toContain(`<meta property="csp-nonce" nonce="${nonce}">`)
    expect(page).toMatch(/<link rel="stylesheet" href="\/build\/assets\/app-[\w-]+\.css">/)

    const script = /src="(\/build\/assets\/app-[\w-]+\.js)"/.exec(page)?.[1] ?? ''
    const asset = await fetch(base + script)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toMatch(/javascript/)
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it("make the client reload after a new build (the manifest's hash is the version)", async () => {
    const html = await (await fetch(`${base}/login`)).text()
    const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1]
    const version = (JSON.parse(json ?? '{}') as { version: string }).version
    expect(version).toMatch(/^[0-9a-f]{32}$/)
    const current = await fetch(`${base}/login`, {
      headers: { 'x-inertia': 'true', 'x-inertia-version': version },
    })
    expect(current.status).toBe(200)
    const stale = await fetch(`${base}/login`, {
      headers: { 'x-inertia': 'true', 'x-inertia-version': 'old-build' },
    })
    expect(stale.status).toBe(409)
    expect(stale.headers.get('x-inertia-location')).toBe(`${base}/login`)
  })

  it('are rendered in German for German browsers', async () => {
    const page = await (
      await fetch(`${base}/login`, { headers: { 'accept-language': 'de' } })
    ).text()
    expect(page).toContain('<html lang="de">')
    expect(page).toContain('<h1>Anmelden</h1>')
    expect(page).toContain('Mit einem Passkey anmelden')
  })
})

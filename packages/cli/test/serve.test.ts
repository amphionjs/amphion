import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Lyre } from '../src/index.ts'
import { tempApp } from './helpers.ts'

// server.ts waits until the fake vite has written its arguments (or for the time in wait-ms),
// then exits, which ends `serve`.
const SERVER = `import { existsSync, readFileSync } from 'node:fs'
const until = Date.now() + Number(readFileSync('wait-ms', 'utf8'))
while (!existsSync('vite-args.json') && Date.now() < until) await new Promise((r) => setTimeout(r, 20))
`
const FAKE_VITE = `import { writeFileSync } from 'node:fs'
writeFileSync('vite-args.json', JSON.stringify(process.argv.slice(2)))
`

describe('serve', () => {
  function app(files: Record<string, string> = {}, wait = 10_000) {
    return tempApp({
      'package.json': '{ "type": "module" }\n',
      'server.ts': SERVER,
      'wait-ms': String(wait),
      'node_modules/vite/package.json':
        '{ "name": "vite", "version": "8.0.0", "type": "module" }\n',
      'node_modules/vite/bin/vite.js': FAKE_VITE,
      ...files,
    })
  }

  it("starts Vite with the app's vite.config.ts loaded by Node, so --conditions reaches its imports", async () => {
    const { app: application, dir } = app({ 'vite.config.ts': 'export default {}\n' })
    const { exitCode } = await Lyre.call(application, 'serve --no-reload')
    expect(exitCode).toBe(0)
    // Vite's default loader bundles the config, and with it workspace packages from their
    // dist/ (an old build), whatever --conditions says.
    expect(JSON.parse(readFileSync(join(dir, 'vite-args.json'), 'utf8'))).toEqual([
      '--configLoader',
      'native',
    ])
  }, 20_000)

  it('starts no Vite without a Vite config, or with --no-vite', async () => {
    const without = app({}, 1000)
    await Lyre.call(without.app, 'serve --no-reload')
    expect(existsSync(join(without.dir, 'vite-args.json'))).toBe(false)

    const skipped = app({ 'vite.config.ts': 'export default {}\n' }, 1000)
    await Lyre.call(skipped.app, 'serve --no-reload --no-vite')
    expect(existsSync(join(skipped.dir, 'vite-args.json'))).toBe(false)
  }, 30_000)
})

// `npm create amphion` must produce a working app. This runs the installer into a scratch folder
// inside the playground (so the @amphion/* workspace packages resolve, from source), then uses
// the new app: lyre commands, an HTTP request, the type checker.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import type { Application } from '@amphion/core'
import { parseKey } from '@amphion/encryption'
import { HttpServer, type RouteDescription } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const run = promisify(execFile)
const pkg = fileURLToPath(new URL('..', import.meta.url))
const repo = join(pkg, '..', '..')
const scratch = join(repo, 'apps', 'playground', '.lyre-tmp', `create-${process.pid}`)
const name = 'my-app'
const app = join(scratch, name)

function installer(...args: string[]) {
  return run(process.execPath, [join(pkg, 'index.js'), ...args], { cwd: scratch })
}

function lyre(...args: string[]) {
  return run(process.execPath, ['--conditions=amphion-source', 'lyre.ts', ...args], { cwd: app })
}

beforeAll(async () => {
  mkdirSync(scratch, { recursive: true })
  await installer(name)
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe('create-amphion', () => {
  it('copies the template, renaming the dotfiles', () => {
    for (const file of [
      'package.json',
      '.gitignore',
      '.env.example',
      'bootstrap/app.ts',
      'lyre.ts',
      'server.ts',
      'routes/web.ts',
      'routes/console.ts',
      'types/routes.ts',
      'tests/Feature/Home.test.ts',
      'storage/logs/.gitkeep',
    ]) {
      expect(existsSync(join(app, file)), file).toBe(true)
    }
    expect(existsSync(join(app, '_gitignore'))).toBe(false)
    const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
    expect(manifest.name).toBe(name)
  })

  it('writes .env with a fresh, valid APP_KEY, readable by its owner only', () => {
    const env = readFileSync(join(app, '.env'), 'utf8')
    const key = /^APP_KEY=(.+)$/m.exec(env)?.[1]
    expect(() => parseKey(key)).not.toThrow()
    expect(statSync(join(app, '.env')).mode & 0o777).toBe(0o600)
    expect(readFileSync(join(app, '.env.example'), 'utf8')).toMatch(/^APP_KEY=$/m)
  })

  it('refuses a folder that is not empty, and odd names', async () => {
    await expect(installer(name)).rejects.toMatchObject({
      stderr: expect.stringContaining('already exists and is not empty'),
    })
    await expect(installer('../escape')).rejects.toMatchObject({
      stderr: expect.stringContaining('Invalid project name'),
    })
  })

  it('runs lyre commands', async () => {
    const routes = JSON.parse((await lyre('route:list', '--json')).stdout) as RouteDescription[]
    expect(routes.map((route) => route.uri)).toEqual(['/', '/up'])
    expect((await lyre('inspire')).stdout).toContain('Simplicity')
    expect(JSON.parse((await lyre('env:check', '--json')).stdout)).toMatchObject({ ok: true })
  })

  it('migrates and seeds its SQLite database, and generates models', async () => {
    await lyre('make:model', 'Post', '-mf')
    const migrated = JSON.parse((await lyre('migrate', '--json')).stdout) as {
      migrations: { name: string }[]
    }
    expect(migrated.migrations).toHaveLength(1)
    expect(existsSync(join(app, 'database/database.sqlite'))).toBe(true)
    expect((await lyre('db:seed')).stdout).toContain('DatabaseSeeder')
    const status = JSON.parse((await lyre('migrate:status', '--json')).stdout) as {
      migrations: { ran: boolean }[]
    }
    expect(status.migrations.every((migration) => migration.ran)).toBe(true)
  })

  it('ships route types that match its routes', async () => {
    await lyre('route:types', '--path=types/generated.ts')
    expect(readFileSync(join(app, 'types/generated.ts'), 'utf8')).toBe(
      readFileSync(join(app, 'types/routes.ts'), 'utf8'),
    )
    rmSync(join(app, 'types/generated.ts'))
  })

  it('serves the welcome page', async () => {
    const application = (await import(pathToFileURL(join(app, 'bootstrap/app.ts')).href))
      .default as Application
    await application.boot()
    const { port } = await application.make(HttpServer).listen(0, '127.0.0.1')
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`)
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('Welcome to Amphion')
    } finally {
      await application.terminate()
    }
  })

  it('type-checks', async () => {
    const tsc = join(repo, 'node_modules', '.bin', 'tsc')
    const result = await run(tsc, ['--noEmit', '-p', join(app, 'tsconfig.json')]).catch(
      (error: { stdout: string }) => error,
    )
    expect(result.stdout).toBe('')
  })
}, 60_000)

describe('the template', () => {
  it('is never released while it depends on an unpublished package', () => {
    // The template may use packages that are still private (not on npm yet), but then
    // create-amphion must not be released: npm install would fail in every new app.
    const template = JSON.parse(readFileSync(join(pkg, 'template/package.json'), 'utf8'))
    const unpublished = Object.keys(template.dependencies as Record<string, string>)
      .filter((dep) => dep.startsWith('@amphion/'))
      .filter((dep) => {
        const manifest = join(repo, 'packages', dep.slice('@amphion/'.length), 'package.json')
        return JSON.parse(readFileSync(manifest, 'utf8')).private === true
      })
    if (unpublished.length === 0) return
    const changesets = readdirSync(join(repo, '.changeset')).filter(
      (file) => file.endsWith('.md') && file !== 'README.md',
    )
    const releasing = changesets.filter((file) =>
      /^["']?create-amphion["']?\s*:/m.test(readFileSync(join(repo, '.changeset', file), 'utf8')),
    )
    expect(
      releasing,
      `create-amphion is released while ${unpublished.join(', ')} are unpublished`,
    ).toEqual([])
  })

  it('depends on the current framework version', () => {
    // The framework packages share one version (a Changesets fixed group). When it moves past
    // what the template asks for, update the ranges in template/package.json.
    const core = JSON.parse(readFileSync(join(repo, 'packages/core/package.json'), 'utf8'))
    const template = JSON.parse(readFileSync(join(pkg, 'template/package.json'), 'utf8'))
    const [major, minor] = String(core.version).split('.')
    for (const [dep, range] of Object.entries(template.dependencies as Record<string, string>)) {
      if (!dep.startsWith('@amphion/')) continue
      expect(range, `${dep} in template/package.json`).toMatch(
        major === '0' ? new RegExp(`^\\^0\\.${minor}\\.`) : new RegExp(`^\\^${major}\\.`),
      )
    }
  })
})

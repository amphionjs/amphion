// Phase 3 exit criterion: `lyre make:controller Posts --resource` creates a working controller
// and `lyre route:list` shows it. This builds a small app in a scratch folder inside the
// playground (so @amphion/* packages resolve), runs lyre in real child processes, then serves
// the new routes and type-checks the generated controller.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import type { Application } from '@amphion/core'
import { generateKey } from '@amphion/encryption'
import { HttpServer, type RouteDescription } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const run = promisify(execFile)
const playground = fileURLToPath(new URL('..', import.meta.url))
const repo = join(playground, '..', '..')
const dir = join(playground, '.lyre-tmp', `exit-${process.pid}-${Date.now()}`)

const files: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'lyre-exit-app',
    private: true,
    type: 'module',
    imports: {
      '#app/*': './app/*',
      '#bootstrap/*': './bootstrap/*',
      '#config/*': './config/*',
      '#routes/*': './routes/*',
    },
  }),
  'tsconfig.json': JSON.stringify({
    extends: '../../../../tsconfig.base.json',
    compilerOptions: {
      noEmit: true,
      allowImportingTsExtensions: true,
      rewriteRelativeImportExtensions: false,
      declaration: false,
      declarationMap: false,
      isolatedDeclarations: false,
    },
    include: ['**/*.ts'],
  }),
  'bootstrap/app.ts': `import { Application } from '@amphion/core'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HttpServiceProvider } from '@amphion/http'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders([EncryptionServiceProvider, HttpServiceProvider])
  .withRouting({ web: () => import('#routes/web.ts') })
  .create()
`,
  'config/app.ts': `export default { name: 'Exit criteria', key: '${generateKey()}' }\n`,
  'routes/web.ts': "import { Route } from '@amphion/http'\n\nRoute.get('/', () => 'home')\n",
  'lyre.ts': `import { Lyre } from '@amphion/cli'
import app from '#bootstrap/app.ts'

await Lyre.handle(app, process.argv.slice(2))
`,
}

function lyre(...args: string[]) {
  return run(process.execPath, ['--conditions=amphion-source', 'lyre.ts', ...args], { cwd: dir })
}

beforeAll(() => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('lyre make:controller Posts --resource, then route:list', () => {
  it('creates the controller', async () => {
    const { stdout } = await lyre('make:controller', 'Posts', '--resource')
    expect(stdout).toContain(
      'Controller [app/Http/Controllers/PostsController.ts] created successfully.',
    )
    expect(existsSync(join(dir, 'app/Http/Controllers/PostsController.ts'))).toBe(true)
  })

  it('lists the resource routes once they point at it', async () => {
    writeFileSync(
      join(dir, 'routes/web.ts'),
      `import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'

Route.get('/', () => 'home')
Route.resource('posts', PostsController)
`,
    )
    const { stdout } = await lyre('route:list', '--json', '--name=posts')
    const routes = JSON.parse(stdout) as RouteDescription[]
    expect(routes.map((route) => [route.name, route.action]).sort()).toEqual([
      ['posts.create', 'PostsController@create'],
      ['posts.destroy', 'PostsController@destroy'],
      ['posts.edit', 'PostsController@edit'],
      ['posts.index', 'PostsController@index'],
      ['posts.show', 'PostsController@show'],
      ['posts.store', 'PostsController@store'],
      ['posts.update', 'PostsController@update'],
    ])

    const table = (await lyre('route:list')).stdout
    expect(table).toMatch(/GET\s+posts \.+ posts\.index › PostsController@index/)
  })

  it('serves the new routes', async () => {
    const url = pathToFileURL(join(dir, 'bootstrap/app.ts')).href
    const app = (await import(url)).default as Application
    await app.boot()
    const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
    try {
      for (const path of ['/posts', '/posts/create', '/posts/1', '/posts/1/edit']) {
        expect((await fetch(`http://127.0.0.1:${port}${path}`)).status, path).toBe(200)
      }
      const created = await fetch(`http://127.0.0.1:${port}/posts`, { method: 'POST' })
      expect(created.status).toBe(200)
    } finally {
      await app.terminate()
    }
  })

  it('type-checks the generated code', async () => {
    const tsc = join(repo, 'node_modules', '.bin', 'tsc')
    const result = await run(tsc, ['--noEmit', '-p', join(dir, 'tsconfig.json')]).catch(
      (error: { stdout: string }) => error,
    )
    expect(result.stdout).toBe('')
    expect(readFileSync(join(dir, 'app/Http/Controllers/PostsController.ts'), 'utf8')).toContain(
      "import type { HttpContext } from '@amphion/http'",
    )
  })
}, 60_000)

describe('the playground', () => {
  it('has current route types in types/routes.ts', async () => {
    const generated = join('.lyre-tmp', `routes-${process.pid}.ts`)
    await run(
      process.execPath,
      ['--conditions=amphion-source', 'lyre.ts', 'route:types', `--path=${generated}`],
      { cwd: playground },
    )
    try {
      expect(
        readFileSync(join(playground, generated), 'utf8'),
        'Run pnpm --filter playground lyre route:types',
      ).toBe(readFileSync(join(playground, 'types/routes.ts'), 'utf8'))
    } finally {
      rmSync(join(playground, generated), { force: true })
    }
  })

  it('stops quietly when its output pipe closes early (lyre route:list | head -1)', async () => {
    const { spawn } = await import('node:child_process')
    const child = spawn(process.execPath, ['--conditions=amphion-source', 'lyre.ts', 'list'], {
      cwd: playground,
    })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.stdout.once('data', () => child.stdout.destroy())
    const code = await new Promise((done) => child.on('exit', done))
    expect(stderr).not.toContain('EPIPE')
    expect(code).toBe(0)
  })

  it('runs its own command and its closure command', async () => {
    const options = { cwd: playground }
    const args = ['--conditions=amphion-source', 'lyre.ts']
    const greet = await run(process.execPath, [...args, 'app:greet', 'Ann', '--shout'], options)
    expect(greet.stdout).toBe('HELLO, ANN!\n')
    const inspire = await run(process.execPath, [...args, 'inspire'], options)
    expect(inspire.stdout).toContain('Simplicity')
  })
}, 30_000)

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { afterEach, describe, expect, it } from 'vitest'
import { routeTypes } from '../src/commands/route-types.ts'
import { HttpServiceProvider, Route } from '../src/index.ts'

const apps: Application[] = []
const dirs: string[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

class PostsController {
  index() {}
  show() {}
}

/** An app with routes and no APP_KEY. */
function makeApp(): Application {
  const dir = mkdtempSync(join(tmpdir(), 'amphion-http-'))
  dirs.push(dir)
  const app = Application.configure({ basePath: dir })
    .withProviders([EncryptionServiceProvider, HttpServiceProvider])
    .withRouting({
      web: () => {
        Route.get('/', () => 'home').name('home')
        Route.get('/posts', [PostsController, 'index']).name('posts.index')
        Route.get('/posts/{post}/{tab?}', [PostsController, 'show']).name('posts.show')
        Route.post('/hooks/{provider-name}', () => '')
      },
      api: () => {
        Route.delete('/tokens/{token}', () => '').name('api.tokens.destroy')
      },
    })
    .create()
  apps.push(app)
  return app
}

describe('console mode', () => {
  it('a server refuses to boot without APP_KEY', async () => {
    await expect(makeApp().boot()).rejects.toMatchObject({ code: 'E_MISSING_APP_KEY' })
  })

  it('lyre commands boot without APP_KEY', async () => {
    const { exitCode } = await Lyre.call(makeApp(), 'route:list')
    expect(exitCode).toBe(0)
  })
})

describe('route:list', () => {
  it('prints the routes sorted by URI, with names and actions', async () => {
    const { output } = await Lyre.call(makeApp(), 'route:list')
    const lines = output.split('\n').filter((line) => line.startsWith('  ') && /\.{3}/.test(line))
    expect(lines.map((line) => line.replace(/ \.+ /, ' … ').trim())).toEqual([
      'GET     / … home › Closure',
      'DELETE  api/tokens/{token} … api.tokens.destroy › Closure',
      'POST    hooks/{provider-name} … Closure',
      'GET     posts … posts.index › PostsController@index',
      'GET     posts/{post}/{tab?} … posts.show › PostsController@show',
    ])
    expect(output).toContain('Showing [5] routes')
  })

  it('filters by method, name and path, and shows middleware with -v', async () => {
    const app = makeApp()
    expect((await Lyre.call(app, 'route:list --method=delete')).output).toContain('api/tokens')
    const named = await Lyre.call(app, 'route:list --name=posts -v')
    expect(named.output).toContain('Showing [2] routes')
    expect(named.output).toContain('⇂ web')
    const none = await Lyre.call(app, 'route:list --path=nothing')
    expect(none.errorOutput).toContain("doesn't have any routes matching the given criteria")
  })

  it('prints router.toJSON() with --json', async () => {
    const { output } = await Lyre.call(makeApp(), 'route:list --json --name=posts.show')
    expect(JSON.parse(output)).toEqual([
      {
        methods: ['GET'],
        uri: '/posts/{post}/{tab?}',
        name: 'posts.show',
        action: 'PostsController@show',
        middleware: ['web'],
        domain: null,
        parameters: [
          { name: 'post', optional: false },
          { name: 'tab', optional: true },
        ],
      },
    ])
  })
})

describe('route:types', () => {
  it('writes types/routes.ts for the named routes', async () => {
    const app = makeApp()
    const { output } = await Lyre.call(app, 'route:types')
    expect(output).toBe('Route types [types/routes.ts] generated for 4 named routes.\n')
    const source = readFileSync(app.makePath('types/routes.ts'), 'utf8')
    expect(source).toContain(`declare module '@amphion/http' {
  interface RouteRegistry {
    'api.tokens.destroy': Params<{ token: Value }>
    home: Params<Record<never, never>>
    'posts.index': Params<Record<never, never>>
    'posts.show': Params<{ post: Value; tab?: Value }>
  }
}`)
  })

  it('breaks long parameter lists and handles apps without named routes', () => {
    const long = routeTypes([
      {
        methods: ['GET'],
        uri: '/',
        name: 'reports.show',
        action: 'Closure',
        middleware: [],
        domain: null,
        parameters: [
          'organization',
          'department',
          'reportIdentifier',
          'periodStart',
          'periodEnd',
        ].map((name) => ({ name, optional: false })),
      },
    ])
    expect(long).toContain("    'reports.show': Params<{\n      organization: Value\n")
    const empty = routeTypes([])
    expect(empty).toContain('\nexport {}\n')
    expect(empty).toContain(
      '  // biome-ignore lint/suspicious/noEmptyInterface: no named routes yet\n  interface RouteRegistry {}',
    )
    const noParameters = routeTypes([
      {
        methods: ['GET'],
        uri: '/',
        name: 'home',
        action: 'Closure',
        middleware: [],
        domain: null,
        parameters: [],
      },
    ])
    expect(noParameters).toContain(
      "import type { TypedRouteParameters as Params } from '@amphion/http'\n",
    )
  })
})

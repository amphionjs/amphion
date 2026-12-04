import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container } from '@amphion/core'
import { DatabaseServiceProvider, Schema } from '@amphion/database'
import { HttpServer, HttpServiceProvider } from '@amphion/http'
import { afterEach, describe, expect, it } from 'vitest'
import { findModelClass, OrmServiceProvider } from '../src/index.ts'

const apps: Application[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function create(basePath: string, routes?: (router: never) => unknown) {
  const app = Application.configure({ basePath })
    .withProviders([DatabaseServiceProvider, OrmServiceProvider, HttpServiceProvider])
    .withConfig({
      database: {
        default: 'sqlite',
        connections: { sqlite: { driver: 'sqlite', database: ':memory:' } },
      },
    })
    .withEnvironment('testing')
    .withRouting(routes ? { web: routes as never } : {})
    .create()
  apps.push(app)
  return app
}

describe('OrmServiceProvider', () => {
  it('binds route parameters to models implicitly, with 404 for missing ones', async () => {
    const Article = (await import('./fixtures/app/app/Models/Article.ts')).default
    class ArticlesController {
      // Listing the model is Amphion's type-hint: the action receives the bound model.
      static methods = { show: [Article], bySlug: [Article] } as const
      show(_ctx: unknown, article: InstanceType<typeof Article>) {
        return { title: article.title }
      }
      bySlug(_ctx: unknown, article: InstanceType<typeof Article>) {
        return { id: article.id }
      }
    }
    const app = create(
      join(import.meta.dirname, 'fixtures', 'app'),
      (router: { get(path: string, handler: unknown): unknown }) => {
        router.get('/articles/{article}', [ArticlesController, 'show'])
        router.get('/by-slug/{article:slug}', [ArticlesController, 'bySlug'])
        router.get('/plain/{article}', ({ params }: { params: Record<string, unknown> }) => ({
          id: params.article,
        }))
      },
    )
    await app.boot()
    await Schema.create('articles', (table) => {
      table.id()
      table.string('title')
      table.string('slug')
    })
    expect(findModelClass('Article')).toBe(Article)
    await Article.create({ title: 'Hello', slug: 'hello' })
    const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
    const base = `http://127.0.0.1:${port}`
    expect(await (await fetch(`${base}/articles/1`)).json()).toEqual({ title: 'Hello' })
    expect(await (await fetch(`${base}/by-slug/hello`)).json()).toEqual({ id: 1 })
    expect((await fetch(`${base}/articles/2`)).status).toBe(404)
    // A closure gets the raw value, as a Laravel action without a type-hint does.
    expect(await (await fetch(`${base}/plain/7`)).json()).toEqual({ id: '7' })
  })

  it('generates models with make:model -a', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'amphion-orm-'))
    dirs.push(dir)
    const app = create(dir)
    const result = await Lyre.call(app, 'make:model BlogPost -a --json')
    expect(result.exitCode, result.errorOutput).toBe(0)
    const model = readFileSync(join(dir, 'app/Models/BlogPost.ts'), 'utf8')
    expect(model).toContain('export default class BlogPost extends Model')
    expect(model).toContain("import BlogPostFactory from '#database/factories/BlogPostFactory.ts'")
    expect(model).toContain('declare id: number')
    const factory = readFileSync(join(dir, 'database/factories/BlogPostFactory.ts'), 'utf8')
    expect(factory).toContain('export default class BlogPostFactory extends Factory<BlogPost>')
    expect(readFileSync(join(dir, 'database/seeders/BlogPostSeeder.ts'), 'utf8')).toContain(
      'BlogPostSeeder',
    )
    expect(readFileSync(join(dir, 'app/Http/Controllers/BlogPostController.ts'), 'utf8')).toContain(
      'destroy',
    )
    const json = JSON.parse(result.output) as { created: string[] }
    expect(json.created).toContain('app/Models/BlogPost.ts')
    const migrations = (await import('node:fs')).readdirSync(join(dir, 'database/migrations'))
    expect(migrations[0]).toMatch(/create_blog_posts_table\.ts$/)
    expect(
      readFileSync(join(dir, 'database/migrations', migrations[0] as string), 'utf8'),
    ).toContain("Schema.create('blog_posts'")
  })
})

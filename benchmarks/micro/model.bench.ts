// ORM model hydration (plan §15 risk "ORM Proxy overhead"). Models are Proxies so `post.title`
// reads the attribute; this measures turning rows into models and reading attributes, against
// plain objects. No database: rows are made in memory.
import { Model } from '@amphion/orm'
import { bench, do_not_optimize, group, summary } from 'mitata'

class Post extends Model {
  static casts = { published_at: 'datetime', votes: 'int' } as const
  declare id: number
  declare title: string
  declare votes: number
}

const rows = Array.from({ length: 1000 }, (_, id) => ({
  id,
  title: `Post ${id}`,
  body: 'Lorem ipsum',
  votes: id % 50,
  published_at: '2026-12-04 09:30:00',
  user_id: 1,
}))
const models = rows.map((row) => Post.newFromBuilder(row))

group('1,000 rows', () => {
  summary(() => {
    bench('plain objects (copy)', () => do_not_optimize(rows.map((row) => ({ ...row }))))
    bench('hydrate models (casts, Proxy)', () =>
      do_not_optimize(rows.map((row) => Post.newFromBuilder(row))),
    )
  })
})

group('read an attribute', () => {
  summary(() => {
    const plain = rows[0] as { title: string }
    const model = models[0] as Post
    bench('plain object', () => do_not_optimize(plain.title))
    bench('model (Proxy get)', () => do_not_optimize(model.title))
  })
})

group('serialize 1,000 models', () => {
  bench('JSON.stringify(models)', () => do_not_optimize(JSON.stringify(models)))
})

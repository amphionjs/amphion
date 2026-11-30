// Route matching and URL generation in @amphion/http, on a realistic route table: 50 resource
// routes plus a few static and constrained ones.
import { ConfigRepository, Container } from '@amphion/core'
import { FindMyWayMatcher, MiddlewareConfig, Router, UrlGenerator } from '@amphion/http'
import { bench, do_not_optimize, group, summary } from 'mitata'

class ResourceController {
  index() {}
  store() {}
  show() {}
  update() {}
  destroy() {}
}

const router = new Router(new Container(), new MiddlewareConfig())
router.get('/', () => 'home')
router.get('/about', () => 'about')
for (const name of [
  'posts',
  'users',
  'comments',
  'tags',
  'teams',
  'projects',
  'invoices',
  'orders',
  'products',
  'reviews',
]) {
  router.apiResource(name, ResourceController)
}
router
  .get('/users/{user}/posts/{post}/comments/{comment}', () => '')
  .name('nested')
  .whereNumber('user')
router.commit()

const matcher = new FindMyWayMatcher()
for (const route of router.getRoutes()) matcher.add(route)
matcher.compile()

const urls = new UrlGenerator(router, new ConfigRepository({ app: { url: 'https://example.com' } }))

group('route matching', () => {
  summary(() => {
    bench('static: GET /about', () => do_not_optimize(matcher.find('GET', '/about', 'example.com')))
    bench('param: GET /products/42', () =>
      do_not_optimize(matcher.find('GET', '/products/42', 'example.com')),
    )
    bench('3 params: GET /users/1/posts/2/comments/3', () =>
      do_not_optimize(matcher.find('GET', '/users/1/posts/2/comments/3', 'example.com')),
    )
    bench('miss: GET /nope/nothing', () =>
      do_not_optimize(matcher.find('GET', '/nope/nothing', 'example.com')),
    )
  })
})

group('URL generation', () => {
  summary(() => {
    bench("route('products.show', { product: 42 })", () =>
      do_not_optimize(urls.route('products.show', { product: 42 })),
    )
    bench("route('nested', [1, 2, 3])", () => do_not_optimize(urls.route('nested', [1, 2, 3])))
  })
})

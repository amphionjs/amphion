// Routes for API clients. They run in the `api` middleware group, under /api.
import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'
import TokensController from '#app/Http/Controllers/TokensController.ts'

Route.get('/status', () => ({ status: 'ok' })).name('api.status')

// An API token for an email and password, limited to 5 tries a minute.
Route.post('/tokens', [TokensController, 'store'])
  .name('api.tokens.store')
  .middleware('throttle:api-tokens')

// {post} becomes the Post model (implicit route model binding); an unknown id answers 404.
// Anyone may read posts; writing needs an API token (auth:api), and PostPolicy decides who may
// change a post.
Route.apiResource('posts', PostsController).only(['index', 'show']).where({ post: '[0-9]+' })
Route.apiResource('posts', PostsController)
  .except(['index', 'show'])
  .where({ post: '[0-9]+' })
  .middleware('auth:api')

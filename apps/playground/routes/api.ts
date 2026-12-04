// Routes for API clients. They run in the `api` middleware group, under /api.
import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'

Route.get('/status', () => ({ status: 'ok' })).name('api.status')

// {post} becomes the Post model (implicit route model binding); an unknown id answers 404.
Route.apiResource('posts', PostsController).where({ post: '[0-9]+' })

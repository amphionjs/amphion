// Routes for API clients. They run in the `api` middleware group, under /api.
import { resolve } from '@amphion/core'
import { Route } from '@amphion/http'
import PostsController from '#app/Http/Controllers/PostsController.ts'
import PostRepository from '#app/Services/PostRepository.ts'

Route.get('/status', () => ({ status: 'ok' })).name('api.status')

// {post} becomes the record; an unknown id answers 404.
Route.bind('post', (id) => resolve(PostRepository).find(Number(id)))
Route.apiResource('posts', PostsController).where({ post: '[0-9]+' })

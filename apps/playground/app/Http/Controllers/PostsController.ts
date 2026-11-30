import type { HttpContext } from '@amphion/http'
import StorePostRequest from '#app/Http/Requests/StorePostRequest.ts'
import UpdatePostRequest from '#app/Http/Requests/UpdatePostRequest.ts'
import PostRepository, { type Post } from '#app/Services/PostRepository.ts'

/**
 * A JSON API resource controller (`Route.apiResource('posts', PostsController)`). `{post}` is
 * bound to the record in routes/api.ts, so a missing post is a 404 before any action runs.
 */
export default class PostsController {
  static inject = [PostRepository] as const
  static methods = { store: [StorePostRequest], update: [UpdatePostRequest] } as const

  posts: PostRepository

  constructor(posts: PostRepository) {
    this.posts = posts
  }

  index() {
    return { data: this.posts.all() }
  }

  async store({ response }: HttpContext, request: StorePostRequest) {
    const post = this.posts.create(await request.validated())
    response.status(201).header('location', `/api/posts/${post.id}`).json({ data: post })
  }

  show({ params }: HttpContext) {
    return { data: params.post as Post }
  }

  async update({ params }: HttpContext, request: UpdatePostRequest) {
    return { data: this.posts.update(params.post as Post, await request.validated()) }
  }

  destroy({ params, response }: HttpContext) {
    this.posts.delete(params.post as Post)
    response.noContent()
  }
}

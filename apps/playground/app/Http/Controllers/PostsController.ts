import type { HttpContext } from '@amphion/http'
import StorePostRequest from '#app/Http/Requests/StorePostRequest.ts'
import UpdatePostRequest from '#app/Http/Requests/UpdatePostRequest.ts'
import Post from '#app/Models/Post.ts'

/**
 * A JSON API resource controller (`Route.apiResource('posts', PostsController)`). Actions that
 * list Post in `static methods` get `{post}` as a Post model (implicit route model binding, like
 * a type-hint in Laravel), so a missing post is a 404 before the action runs.
 */
export default class PostsController {
  static methods = {
    store: [StorePostRequest],
    show: [Post],
    update: [UpdatePostRequest, Post],
    destroy: [Post],
  } as const

  /** GET /api/posts?page=2: 15 posts per page, with their author. */
  async index() {
    return Post.query().with('author').latest('id').paginate()
  }

  async store({ auth, response }: HttpContext, request: StorePostRequest) {
    const user = await auth.user()
    const post = await Post.create({ ...(await request.validated()), user_id: user?.id ?? null })
    // Reload it, so the response has the database defaults (published: false) too.
    await post.refresh()
    response.status(201).header('location', `/api/posts/${post.id}`).json({ data: post })
  }

  async show(_ctx: HttpContext, post: Post) {
    return { data: await post.load('author', 'comments') }
  }

  async update(ctx: HttpContext, request: UpdatePostRequest, post: Post) {
    // PostPolicy: only the author (403 otherwise).
    await ctx.authorize('update', post)
    await post.update(await request.validated())
    return { data: post }
  }

  async destroy(ctx: HttpContext, post: Post) {
    await ctx.authorize('delete', post)
    await post.delete()
    ctx.response.noContent()
  }
}

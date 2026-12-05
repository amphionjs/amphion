import type Post from '#app/Models/Post.ts'
import type User from '#app/Models/User.ts'

/**
 * Who may change posts. The gate finds it by name for the Post model; PostsController asks it
 * with ctx.authorize('update', post).
 */
export default class PostPolicy {
  /** Any logged-in user may write a post. */
  create(_user: User): boolean {
    return true
  }

  /** Only the author may update the post. */
  update(user: User, post: Post): boolean {
    return user.id === post.user_id
  }

  /** Only the author may delete the post. */
  delete(user: User, post: Post): boolean {
    return user.id === post.user_id
  }
}

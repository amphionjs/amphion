/** A post, until the ORM arrives in Phase 4. */
export interface Post {
  id: number
  title: string
  body: string
  published: boolean
  createdAt: string
}

/** The fields a client may send. */
export type PostInput = Pick<Post, 'title' | 'body'> & { published?: boolean }

/**
 * Posts kept in memory, so the playground has a CRUD API before the database layer exists
 * (Phase 4). Registered as a singleton in AppServiceProvider.
 */
export default class PostRepository {
  #posts = new Map<number, Post>()
  #nextId = 1

  all(): Post[] {
    return [...this.#posts.values()]
  }

  find(id: number): Post | undefined {
    return this.#posts.get(id)
  }

  create(input: PostInput): Post {
    const post: Post = {
      id: this.#nextId++,
      title: input.title,
      body: input.body,
      published: input.published ?? false,
      createdAt: new Date().toISOString(),
    }
    this.#posts.set(post.id, post)
    return post
  }

  update(post: Post, input: Partial<PostInput>): Post {
    const updated = { ...post, ...input }
    this.#posts.set(post.id, updated)
    return updated
  }

  delete(post: Post): void {
    this.#posts.delete(post.id)
  }
}

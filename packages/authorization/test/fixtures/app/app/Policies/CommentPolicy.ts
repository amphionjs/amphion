// Found by convention for the Comment model in the authorization tests.
export default class CommentPolicy {
  static guests = ['view'] as const

  view(): boolean {
    return true
  }

  delete(
    user: { getAuthIdentifier(): unknown },
    comment: { getAttribute(key: string): unknown },
  ): boolean {
    return user.getAuthIdentifier() === comment.getAttribute('user_id')
  }
}

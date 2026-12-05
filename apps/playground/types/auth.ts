// Types the logged-in user: `await ctx.auth.user()` returns a User.
import type User from '#app/Models/User.ts'

declare module '@amphion/auth' {
  interface AuthenticatesAs {
    user: User
  }
}

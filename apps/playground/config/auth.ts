import { defineAuthConfig } from '@amphion/auth'

// Who is making the request. Read the user with `await ctx.auth.user()`, or another guard's with
// `ctx.auth.guard('api')`.
export default defineAuthConfig({
  defaults: {
    // routes/web.ts logs users in with the session.
    guard: 'web',
  },

  guards: {
    // A login form and a session cookie, with "remember me".
    web: { driver: 'session', provider: 'users' },
    // API tokens in `Authorization: Bearer <token>`, made by user.createToken().
    api: { driver: 'token', provider: 'users' },
  },

  providers: {
    users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
  },
})

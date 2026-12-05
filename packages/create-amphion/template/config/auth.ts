import { defineAuthConfig } from '@amphion/auth'

// Who is making the request: `await ctx.auth.user()`, `ctx.auth.guard('api')`.
export default defineAuthConfig({
  defaults: {
    guard: 'web',
    passwords: 'users',
  },

  guards: {
    // A login form and the session cookie, with "remember me".
    web: { driver: 'session', provider: 'users' },
    // API tokens in `Authorization: Bearer <token>`: node lyre.ts install:api.
    api: { driver: 'token', provider: 'users' },
  },

  providers: {
    users: { driver: 'orm', model: () => import('#app/Models/User.ts') },
  },

  // Password reset links: they expire after 60 minutes, and a user gets one a minute.
  passwords: {
    users: { provider: 'users', table: 'password_reset_tokens', expire: '60m', throttle: '60s' },
  },

  // How long the password.confirm middleware trusts a confirmed password.
  passwordTimeout: '3h',
})

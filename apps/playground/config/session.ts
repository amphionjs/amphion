import { defineSessionConfig } from '@amphion/session'
import env from '#bootstrap/env.ts'

// Sessions for the routes in routes/web.ts. Read a value with config('session.driver').
export default defineSessionConfig({
  // database (the sessions table), cookie (an encrypted cookie) or memory (tests).
  driver: env.get('SESSION_DRIVER'),

  // How long an idle session lives, and whether it ends when the browser closes.
  lifetime: env.get('SESSION_LIFETIME'),
  expireOnClose: false,

  // The session cookie. It is encrypted, HttpOnly and SameSite=Lax; Secure in production.
  cookie: 'playground_session',

  // The table of the database driver (node lyre.ts make:session-table).
  table: 'sessions',
})

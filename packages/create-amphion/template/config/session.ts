import { defineSessionConfig } from '@amphion/session'
import env from '#bootstrap/env.ts'

// Sessions for the routes in routes/web.ts.
export default defineSessionConfig({
  // database (the sessions table), cookie (an encrypted cookie) or memory (tests).
  driver: env.get('SESSION_DRIVER'),

  // How long an idle session lives, and whether it ends when the browser closes.
  lifetime: env.get('SESSION_LIFETIME'),
  expireOnClose: false,

  // The session cookie: encrypted, HttpOnly, SameSite=Lax, and Secure in production.
  cookie: `${env
    .get('APP_NAME')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')}_session`,

  // The table of the database driver.
  table: 'sessions',
})

import { defineServicesConfig } from '@amphion/socialite'
import env from '#bootstrap/env.ts'

// Third-party services. GitHub login works once GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are
// set: create an OAuth app at https://github.com/settings/developers with the callback
// http://localhost:3000/auth/github/callback.
export default defineServicesConfig({
  github: {
    clientId: env.get('GITHUB_CLIENT_ID'),
    clientSecret: env.get('GITHUB_CLIENT_SECRET'),
    redirect: '/auth/github/callback',
  },
})

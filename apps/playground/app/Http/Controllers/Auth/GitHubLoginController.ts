import { randomBytes } from 'node:crypto'
import { startTwoFactorChallenge } from '@amphion/auth'
import type { HttpContext } from '@amphion/http'
import { Socialite } from '@amphion/socialite'
import User from '#app/Models/User.ts'

/** Logging in with GitHub (config/services.ts), like the Laravel Socialite documentation. */
export default class GitHubLoginController {
  redirect() {
    return Socialite.driver('github').redirect()
  }

  async callback(ctx: HttpContext) {
    const github = await Socialite.driver('github').user()
    let user = await User.query().where('github_id', github.id).first()
    if (user === undefined) {
      if (github.email === undefined || !github.emailVerified) {
        return ctx.response
          .redirect()
          .to('/login')
          .with('status', 'Your GitHub account has no verified email.')
      }
      const email = github.email.toLowerCase()
      // Never take over an existing account by email: its owner links GitHub after logging in.
      if ((await User.query().where('email', email).first()) !== undefined) {
        return ctx.response
          .redirect()
          .to('/login')
          .with('status', 'An account with this email exists. Log in with your password.')
      }
      user = await User.forceCreate({
        name: github.name ?? github.nickname ?? email,
        email,
        password: randomBytes(32).toString('base64url'),
        github_id: github.id,
        email_verified_at: Temporal.Now.instant(),
      })
    }
    if (user.hasEnabledTwoFactorAuthentication()) {
      startTwoFactorChallenge(ctx, user)
      return ctx.response.redirect().to('/two-factor-challenge')
    }
    await ctx.auth.login(user)
    return ctx.response.redirect().intended('/dashboard')
  }
}

# Two-factor authentication

`@amphion/auth` adds a second factor to logins with time-based one-time passwords (TOTP), the six-digit codes of apps such as 1Password, Google Authenticator or Aegis. It works like Laravel Fortify: once two-factor authentication is on, a right password is not enough; the user also enters a code, or one of their recovery codes.

- **The secret is encrypted at rest** with the app key.
- **Recovery codes are hashed at rest** (SHA-256) and each works once.
- **A code works once.** A code seen over someone's shoulder cannot be used again in its 30 seconds.

## The columns

```ts
import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  async up() {
    await Schema.table('users', (table) => {
      table.text('two_factor_secret').nullable()
      table.text('two_factor_recovery_codes').nullable()
      table.timestamp('two_factor_confirmed_at').nullable()
    })
  }

  async down() {
    await Schema.table('users', (table) => {
      table.dropColumn('two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at')
    })
  }
}
```

Cast `two_factor_confirmed_at` to `datetime` in the User model.

## Turning it on

```ts
import type User from '#app/Models/User.ts'

export async function setUp(user: User) {
  const recoveryCodes = await user.enableTwoFactorAuthentication() // show these once
  const uri = user.twoFactorOtpauthUrl() // otpauth://totp/... for the app (or a QR code)
  return { recoveryCodes, uri }
}

export async function confirm(user: User, code: string) {
  return user.confirmTwoFactorAuthentication(code) // true once the app's code is right
}
```

Two-factor authentication counts from `confirmTwoFactorAuthentication()`, so a user who never finished setting it up is not locked out.

The other methods:
- `hasEnabledTwoFactorAuthentication()`, `disableTwoFactorAuthentication()`;
- `regenerateRecoveryCodes()` (returns the new codes) and `recoveryCodesLeft()`;
- `verifyTwoFactorCode(code)` and `useRecoveryCode(code)`.

Put these pages behind [`password.confirm`](./authentication#confirming-the-password), as the playground does.

::: info Different from Fortify
Fortify encrypts the recovery codes, so it can show them again at any time. Amphion hashes them, like passwords, so they are shown only when they are made; a user who lost them makes new ones.
:::

## Logging in with a second factor

`auth.attemptWhen()` (Laravel's) logs in only when every callback agrees. Start the challenge from it:

```ts
import { completeTwoFactorChallenge, startTwoFactorChallenge } from '@amphion/auth'
import { Route } from '@amphion/http'
import { ValidationException } from '@amphion/validator'
import type User from '#app/Models/User.ts'

Route.post('/login', async (ctx) => {
  const { auth, request, response } = ctx
  const remember = request.boolean('remember')
  let challenged = false
  const ok = await auth.attemptWhen(
    { email: request.input('email'), password: request.input('password') },
    (user) => {
      if ((user as User).hasEnabledTwoFactorAuthentication()) {
        startTwoFactorChallenge(ctx, user, remember)
        challenged = true
        return false // right password, but not logged in yet
      }
      return true
    },
    remember,
  )
  if (challenged) return response.redirect().to('/two-factor-challenge')
  if (!ok) throw new ValidationException({ email: ['These credentials do not match our records.'] })
  return response.redirect().intended('/dashboard')
}).middleware('throttle:login')

Route.post('/two-factor-challenge', async (ctx) => {
  const ok = await completeTwoFactorChallenge(ctx, {
    code: ctx.request.input('code') as string | null,
    recoveryCode: ctx.request.input('recovery_code') as string | null,
  })
  if (!ok) throw new ValidationException({ code: ['The provided two factor authentication code was invalid.'] })
  return ctx.response.redirect().intended('/dashboard')
}).middleware('throttle:two-factor')
```

The challenge remembers the user in the session for 10 minutes. `twoFactorChallengedUser(ctx)` reads it, for the challenge page. Throttle the challenge like the login:

```ts
import { Limit, RateLimiter } from '@amphion/http'

RateLimiter.for('two-factor', (ctx) =>
  Limit.perMinute(5).by(String(ctx.session.get<{ id?: unknown }>('login', {}).id ?? ctx.request.ip())),
)
```

Issuer: the app name, or `twoFactor.issuer` in `config/auth.ts`.

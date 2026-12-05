# Email verification

`@amphion/auth` checks that a user owns their email address, like Laravel: after registering, the user gets a signed link, and routes with the `verified` middleware wait until they click it.

The users table needs a nullable `email_verified_at` timestamp. `Authenticatable` gives the User model:
- `hasVerifiedEmail()` and `markEmailAsVerified()`;
- `sendEmailVerificationNotification()`;
- `getEmailForVerification()`.

## The routes

```ts
import { verifyEmail } from '@amphion/auth'
import { Route } from '@amphion/http'
import type User from '#app/Models/User.ts'

// The page unverified users are sent to.
Route.get('/email/verify', () => 'Check your email for a verification link.')
  .name('verification.notice')
  .middleware('auth')

// The link from the email.
Route.get('/email/verify/{id}/{hash}', async (ctx) => {
  await verifyEmail(ctx)
  return ctx.response.redirect().intended('/dashboard')
})
  .name('verification.verify')
  .middleware(['auth', 'signed', 'throttle:6,1'])

// Sending the link again.
Route.post('/email/verification-notification', async ({ auth, response }) => {
  await ((await auth.user()) as User).sendEmailVerificationNotification()
  return response.redirect().back().with('status', 'A new verification link has been sent.')
})
  .name('verification.send')
  .middleware(['auth', 'throttle:6,1'])
```

The link is a [signed URL](./urls#signed-urls) that expires after 60 minutes (`verificationExpire` in `config/auth.ts`). Its `hash` is the SHA-256 of the email, so a link stops working if the email changes.

`verifyEmail(ctx)` is Laravel's `EmailVerificationRequest`. It checks that the link belongs to the logged-in user (`E_UNAUTHORIZED_ACTION` otherwise), marks the email verified, and fires the `verified` event once.

Send the first link after registration with `await user.sendEmailVerificationNotification()`. Like the password reset link, it is built on `app.url` (`user.emailVerificationUrl()`), written to stderr when `APP_DEBUG` is on, and refused otherwise until you override the method ([password reset](./password-reset#sending-the-link)).

## Protecting routes

```ts
import { Route } from '@amphion/http'

Route.get('/dashboard', () => 'Welcome').middleware(['auth', 'verified'])
```

A user without a verified email gets `E_EMAIL_NOT_VERIFIED` (403, "Your email address is not verified."). Browsers are sent to the `verification.notice` route, and come back after verifying. `verified:<route-name>` names another notice page.

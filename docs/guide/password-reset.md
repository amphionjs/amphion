# Password reset

`@amphion/auth` resets forgotten passwords the way Laravel does: the user asks for a link, the link carries a one-time token, and the token lets them choose a new password.

- **Hashed at rest.** A token is 64 random hex characters; the table keeps only its SHA-256.
- **Expiring and single-use.** It expires after 60 minutes and works once.
- **Throttled.** A user gets at most one link a minute.
- **Other sessions end.** The new password logs the user out of their other sessions, as [any password change](./authentication#logging-out-other-devices) does.

## The table

Laravel 11 creates it in the users migration:

```ts
import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  async up() {
    await Schema.create('password_reset_tokens', (table) => {
      table.string('email').primary()
      table.string('token')
      table.timestamp('created_at').nullable()
    })
  }

  async down() {
    await Schema.dropIfExists('password_reset_tokens')
  }
}
```

## Sending the link

```ts
import { Password } from '@amphion/auth'
import { Route } from '@amphion/http'
import { vine } from '@amphion/validator'

Route.post('/forgot-password', async ({ request, response }) => {
  const { email } = await request.validate(vine.object({ email: vine.string().email() }))
  await Password.sendResetLink({ email: email.toLowerCase() })
  return response.redirect().back().with('status', 'If that email has an account, we have sent it a password reset link.')
}).middleware('throttle:6,1')
```

`sendResetLink()` returns a status:
- `Password.RESET_LINK_SENT`;
- `Password.INVALID_USER` (no such email);
- `Password.RESET_THROTTLED`.

`Password.message(status)` gives Laravel's sentence for each.

::: tip Do not reveal which emails exist
Laravel's starter kits tell the visitor when an email has no account. The example above answers the same thing either way, so the form cannot be used to find out who is registered.
:::

The link goes through `user.sendPasswordResetNotification(token)`. It points to the `password.reset` route with the token and the email, `/reset-password/{token}?email=...`, on **`app.url`**. Set `APP_URL`: a link built from the request would use the `Host` header the client sent, so an attacker could have a victim's token sent to their own domain. In production, Amphion refuses to build the link without `app.url`.

::: warning Until mail arrives (Phase 7)
With `APP_DEBUG=true`, outside production, the default `sendPasswordResetNotification()` writes the link to stderr, so you can open it during development (like Laravel's `log` mailer). Otherwise it throws `E_LINK_DELIVERY_NOT_CONFIGURED`, because a link carries a secret token that must not end up in logs. Override the method in your User model to send the link your way, with `passwordResetUrl()`:

<!-- fragment -->
```ts
async sendPasswordResetNotification(token: string) {
  await myMailer.send(this.email, this.passwordResetUrl(token))
}
```
:::

## Resetting the password

```ts
import { Password } from '@amphion/auth'
import { Route } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import type User from '#app/Models/User.ts'

Route.get('/reset-password/{token}', () => 'the form: token, email, password, password_confirmation').name('password.reset')

Route.post('/reset-password', async ({ request, response }) => {
  const data = await request.validate(
    vine.object({
      token: vine.string(),
      email: vine.string().email(),
      password: vine.string().minLength(8).confirmed(),
    }),
  )
  const status = await Password.reset(
    { email: data.email.toLowerCase(), token: data.token, password: data.password },
    async (user, password) => {
      const model = user as User
      model.password = password // the hashed cast hashes it
      await model.save()
    },
  )
  if (status !== Password.PASSWORD_RESET) {
    throw new ValidationException({ email: [Password.message(status)] })
  }
  return response.redirect().to('/login').with('status', Password.message(status))
})
```

`reset()` checks the token, calls your callback with the user and the new password, deletes the token, and fires the `passwordReset` [auth event](./authentication#events).

## Configuration

```ts
// config/auth.ts
import { defineAuthConfig } from '@amphion/auth'

export default defineAuthConfig({
  defaults: { passwords: 'users' },
  passwords: {
    users: { provider: 'users', table: 'password_reset_tokens', expire: '60m', throttle: '60s' },
  },
})
```

These are the defaults. `Password.broker('admins')` uses another broker.

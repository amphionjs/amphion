# Passkeys

A passkey is a key pair kept by the user's device or password manager. It logs in with a fingerprint, a face or a PIN, without a password, and it cannot be phished: the browser only uses it on the site it was made for.

`@amphion/auth` handles passkeys (WebAuthn) through [`@simplewebauthn/server`](https://simplewebauthn.dev), an optional package. The page uses `@simplewebauthn/browser`.

```bash
npm install @simplewebauthn/server @simplewebauthn/browser
```

- **User verification is required** (the PIN or biometric), so a passkey is two factors on its own, and a passkey login skips the [two-factor](./two-factor) code.
- **Each ceremony's challenge** lives in the session, works once, and expires after 5 minutes.
- **Cloned keys are caught.** The signature counter must grow when the authenticator keeps one.

## The table

```ts
import { Migration, Schema } from '@amphion/database'

export default class extends Migration {
  async up() {
    await Schema.create('passkeys', (table) => {
      table.id()
      table.morphs('owner')
      table.string('name')
      table.string('credential_id').unique()
      table.text('public_key')
      table.bigInteger('counter').default(0)
      table.text('transports').nullable()
      table.boolean('backed_up').default(false)
      table.timestamp('last_used_at').nullable()
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('passkeys')
  }
}
```

The `Passkey` model and `user.passkeys()` come with `@amphion/auth`. The owner is polymorphic, like API tokens, so a passkey of one model (an `Admin`) can never log in as another (a `User` with the same id). Delete a user's passkeys with the user: `await user.passkeys().delete()`.

## Adding a passkey

Two JSON routes for a logged-in user (put them behind [`password.confirm`](./authentication#confirming-the-password)):

```ts
import { passkeyRegistrationOptions, registerPasskey } from '@amphion/auth'
import { Route } from '@amphion/http'
import type User from '#app/Models/User.ts'

Route.post('/user/passkeys/options', async (ctx) =>
  passkeyRegistrationOptions(ctx, (await ctx.auth.user()) as User),
).middleware(['auth', 'password.confirm'])

Route.post('/user/passkeys', async (ctx) => {
  const user = (await ctx.auth.user()) as User
  await registerPasskey(ctx, user, ctx.request.input('response') as never, String(ctx.request.input('name')))
  return { ok: true }
}).middleware(['auth', 'password.confirm'])
```

The page asks the browser:

<!-- fragment -->
```js
const options = await post('/user/passkeys/options')
const response = await SimpleWebAuthnBrowser.startRegistration({ optionsJSON: options })
await post('/user/passkeys', { name: 'My laptop', response })
```

`post()` here sends JSON with the `X-CSRF-TOKEN` header ([CSRF protection](./csrf)).

## Logging in with a passkey

```ts
import { loginWithPasskey, passkeyAuthenticationOptions } from '@amphion/auth'
import { Route } from '@amphion/http'

Route.post('/passkeys/login/options', (ctx) => passkeyAuthenticationOptions(ctx)).middleware('throttle:login')

Route.post('/passkeys/login', async (ctx) => {
  await loginWithPasskey(ctx, ctx.request.input('response') as never)
  return { redirect: ctx.response.redirect().getIntendedUrl('/dashboard') }
}).middleware('throttle:login')
```

The options name no user: the browser offers the passkeys it has for the site. `verifyPasskey(ctx, response)` returns the user without logging in. A response that does not verify throws `E_PASSKEY_INVALID` (422).

## Configuration

```ts
// config/auth.ts
import { defineAuthConfig } from '@amphion/auth'

export default defineAuthConfig({
  passkeys: { rpName: 'My App', rpId: 'example.com', origin: 'https://example.com' },
})
```

By default the name is `app.name`, and the id and origin come from `app.url`. Without it, development uses the request's host; production refuses, since a client chooses its `Host` header. The id must be the site's domain, and the origin must match exactly. Browsers allow passkeys on `http://localhost` for development, otherwise only over HTTPS.

::: info Not in Laravel
Laravel has no first-party passkeys. Amphion follows the usual WebAuthn shape: discoverable credentials, `attestation: 'none'`, and user verification required.
:::

The playground's login and security pages show the full flow, including the browser script (`resources/assets/passkeys.js`).

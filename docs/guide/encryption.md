# Encryption

`@amphion/encryption` gives you two tools, both keyed from your app's `APP_KEY`:

- **`Encrypter`** encrypts values with AES-256-GCM, like Laravel's `Crypt`. Nobody can read the value or change it without the key.
- **`MessageVerifier`** signs values with HMAC-SHA256. Anyone can read a signed value, but nobody can change it or make a new one without the key. Use it for tokens in links.

Both are thin wrappers over `node:crypto`. Amphion uses them for encrypted cookies and signed URLs.

## Configuration

Register the provider and set the key in `config/app.ts`:

```ts
// bootstrap/providers.ts
import { EncryptionServiceProvider } from '@amphion/encryption'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [EncryptionServiceProvider, AppServiceProvider]
```

```ts
// config/app.ts
import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  // ...
  key: env.get('APP_KEY'),
  previousKeys: (env.get('APP_PREVIOUS_KEYS') ?? '').split(',').filter(Boolean),
})
```

In `bootstrap/env.ts`, declare `APP_KEY: Env.string().optional()`. It is optional there on purpose. The encrypter reports a missing key itself, with the command that creates one, and commands that need no key can still run without it.

### Generating a key

A key is 32 random bytes, written as `base64:` followed by base64, the same format as Laravel's. Create one with:

```bash
node lyre.ts key:generate
```

It writes the key to `.env`:

```ini
APP_KEY=base64:3JUT69/8us9drxYDKeF5D1uKI9iEPC4HfYx/3TRWpqQ=
```

- **No `.env` yet.** It creates one from `.env.example`, readable by its owner only.
- **A key is already set, or the app is in production.** It asks before writing. `--force` skips the question; without a terminal the answer is no.
- **Printing the key.** It never prints the key unless you ask with `--show`, which prints a new key and writes nothing.

Use a different key in each environment, and never commit `.env`. Anyone with the key can read every encrypted value and forge every signed one. You can also make a key in code with `generateKey()`.

### Rotating the key

To replace a key without breaking existing cookies and links, move the old key into `APP_PREVIOUS_KEYS`:

```ini
APP_KEY=base64:<new key>
APP_PREVIOUS_KEYS=base64:<old key>
```

New values are encrypted and signed with `APP_KEY` only. Values made with a key in `APP_PREVIOUS_KEYS` (comma-separated) still decrypt and verify. Remove an old key once nothing that uses it is still around.

## Encrypting values

Resolve the `Encrypter` from the container:

```ts
import { Encrypter } from '@amphion/encryption'

export default class ReportService {
  static inject = [Encrypter] as const
  encrypter: Encrypter
  constructor(encrypter: Encrypter) {
    this.encrypter = encrypter
  }

  share(reportId: number): string {
    return this.encrypter.encrypt({ reportId }, { purpose: 'report-share', expiresIn: '7d' })
  }

  open(payload: string): { reportId: number } {
    return this.encrypter.decrypt(payload, { purpose: 'report-share' })
  }
}
```

- `encrypt(value, options?)` takes any JSON-serializable value and returns a string.
- `decrypt(payload, options?)` returns the value. It throws `DecryptException` (`E_DECRYPT`) when the payload was changed, made with another key or purpose, or has expired.
- `encryptString()` and `decryptString()` skip the JSON step and work on strings as they are.

Options:

| Option | Meaning |
| --- | --- |
| `purpose` | What the value is for, such as a cookie name. Decrypting with a different purpose fails, so a value cannot be moved from one place to another. |
| `expiresIn` | How long the value stays valid: milliseconds, or a duration such as `'30m'`, `'7d'` or `'1h 30m'` (see `parseDuration()` on the [helpers](./helpers) page). |

Each call uses a new random IV, so encrypting the same value twice gives different payloads. A payload is `iv.ciphertext.tag` in base64url, so it can go in a cookie or a URL without escaping.

::: info Different from Laravel
Laravel's payload is base64-encoded JSON and uses AES-256-CBC with an HMAC by default. Amphion's payload is shorter and uses AES-256-GCM, which authenticates the data itself. The two formats are not compatible, so an Amphion app cannot decrypt a Laravel cookie, even with the same key.
:::

## Signing values

Use the `MessageVerifier` when the value does not need to be secret but must not be changed, such as a user id in an unsubscribe link:

```ts
import { MessageVerifier } from '@amphion/encryption'

export default class UnsubscribeLinks {
  static inject = [MessageVerifier] as const
  verifier: MessageVerifier
  constructor(verifier: MessageVerifier) {
    this.verifier = verifier
  }

  token(userId: number): string {
    return this.verifier.sign({ userId }, { purpose: 'unsubscribe', expiresIn: '30d' })
  }

  userId(token: string): number | null {
    return this.verifier.unsign<{ userId: number }>(token, { purpose: 'unsubscribe' })?.userId ?? null
  }
}
```

- `sign(value, options?)` returns `data.signature`. The data part is only base64url-encoded, so do not put secrets in it.
- `unsign(token, options?)` returns the value, or `null` when the signature is wrong, the purpose differs, or the token has expired.
- `signature(data)` and `check(data, signature)` sign a plain string. Signed URLs use them.

Signatures are compared in constant time (`crypto.timingSafeEqual`).

## How the keys are used

The encrypter and the verifier never use `APP_KEY` directly. Each derives its own subkey with HKDF-SHA256, so the same key bytes are never used for both AES and HMAC. On a recent laptop (Node 26), encrypting or decrypting a cookie-sized value takes about 3.5 µs, and signing or verifying one about 2 to 2.5 µs (`pnpm bench encryption`).

## Errors

| Code | Meaning |
| --- | --- |
| `E_MISSING_APP_KEY` | `APP_KEY` is not set. The hint gives the command that creates one. |
| `E_INVALID_APP_KEY` | A key in `APP_KEY` or `APP_PREVIOUS_KEYS` is not `base64:` plus 32 bytes. The message names the variable and never shows the key. |
| `E_DECRYPT` | A payload could not be decrypted: it was changed, made with another key or purpose, or has expired. |

# Security defaults

Amphion is secure by default: every protection below is on in a new app, and turning one off takes an explicit line of code. This page lists them, with the tests that prove each one. `apps/playground/tests/secure-defaults.test.ts` checks them all end to end, on the real playground app in production mode.

## The checklist

| Default | What it does | Tests |
| --- | --- | --- |
| Escaped output | React escapes what pages render; the page object in the HTML escapes `<`, so no value ends its script element; `html` escapes what root views print | `secure-defaults.test.ts` "escapes what users typed", `packages/inertia/test/inertia.test.ts`, `packages/http/test/csp-nonce.test.ts` |
| No inline scripts without a nonce | The default CSP has no `unsafe-inline`; scripts the app prints carry a new nonce per response ([nonces](./security-headers.md#nonces)) | `packages/http/test/csp-nonce.test.ts`, `apps/playground/tests/frontend.test.ts`, `auth.test.ts` |
| Static files stay in `public/` | No dotfiles, `..`, encoded slashes or symlinks out of the folder ([Vite](./vite.md#files-in-public)) | `packages/http/test/static-files.test.ts` |
| Hidden secrets | `Authenticatable` hides `password` and `remember_token` from JSON; API tokens hide their hash | `secure-defaults.test.ts`, `packages/auth/test/token-guards.test.ts` |
| Hashed passwords | argon2id, salted, with Laravel's costs; outdated hashes are replaced at login | `packages/hash/test/hash.test.ts`, `secure-defaults.test.ts` |
| CSRF protection | Every web route refuses a `POST`, `PUT`, `PATCH` or `DELETE` without the session's token, or marked cross-site by the browser ([CSRF](./csrf)) | `packages/session/test/http.test.ts`, `secure-defaults.test.ts` |
| Session cookies | Encrypted, `HttpOnly`, `SameSite=Lax`, `Secure` in production; a new id at login, an empty session at logout; ids the server does not know are never adopted | `packages/session/test/*.test.ts`, `secure-defaults.test.ts` |
| Constant-time comparisons | Tokens, signatures, hashes and fingerprints are compared with `crypto.timingSafeEqual` | `tests/repo/security.test.ts` (the code), and the "differs by one character" tests |
| No open redirects | `redirect().back()`, `to()` and `intended()` never leave the app | `packages/http/test/response.test.ts`, `secure-defaults.test.ts` |
| Links on `app.url` | Reset and verification links never use the request's `Host` header | `packages/auth/test/review-fixes.test.ts` |
| CORS closed | No origin gets CORS headers until listed ([CORS](./security-headers)) | `packages/http/test/security.test.ts`, `secure-defaults.test.ts` |
| Security headers | CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, HSTS over HTTPS in production | `packages/http/test/security.test.ts`, `secure-defaults.test.ts` |
| Debug off in production | Error pages never show stacks or source in production, even with `APP_DEBUG=true` | `packages/http/test/server.test.ts`, `packages/http/test/exceptions.test.ts`, `secure-defaults.test.ts` |
| Input limits | Body, upload, header and query sizes are limited (413 above them) | `packages/http/test/request.test.ts`, `secure-defaults.test.ts` |
| Login throttling | Logins, 2FA codes and token requests are rate limited; simultaneous attempts cannot slip under the limit | `packages/http/test/rate-limiting.test.ts`, `secure-defaults.test.ts`, `apps/playground/tests/api.test.ts` |
| No secrets in logs | Errors print no properties, debug pages redact secret headers, auth events carry no passwords, reset links are printed only with `APP_DEBUG` | `packages/http/test/exceptions.test.ts`, `packages/auth/test/session-guard.test.ts`, `secure-defaults.test.ts` |

## OWASP ZAP

Every CI run scans the playground with [OWASP ZAP](https://www.zaproxy.org/)'s baseline scan: a crawler plus passive checks of every response. The job fails on any high-risk alert. Run it yourself with Docker:

```bash
pnpm security:zap
```

It starts the playground in production mode on a fresh SQLite database. The reports land in `.zap/report.html` and `.zap/report.json`.

The remaining alerts are deliberate:

| Alert | Risk | Why it stays |
| --- | --- | --- |
| Cookie No HttpOnly Flag (`XSRF-TOKEN`) | Low | Scripts must read this cookie to send it back as `X-XSRF-TOKEN`. It holds the CSRF token, encrypted, never the session. Laravel sends the same cookie. |
| Cross-Origin-Embedder-Policy missing | Low | `require-corp` would break every cross-origin image, font or script an app embeds. Set it in `headers` when your app needs cross-origin isolation. |
| Permissions Policy not set | Low | A strict default would break apps that use the camera, geolocation or payments. Laravel sets none either. |
| Session management, storable content, authentication request | Info | ZAP notes them; they are what a login page does. |

## A separate security package?

AdonisJS keeps CSRF protection and the security headers in `@adonisjs/shield`, installed by its starter kits. Amphion keeps them built in: CSRF in `@amphion/session`, the headers in `@amphion/http`. An app put together by hand cannot forget them.

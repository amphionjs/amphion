# @amphion/auth: rules for agents

Authentication. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Guards belong to one request.** `AuthManager` (a singleton) holds config, drivers, providers and listeners; guards hold the request's user and are built per request by `ctx.auth` (`Authenticator`). Never cache a user, a token or a guard in the manager.
2. **Reading the user is async.** `user()`, `check()`, `id()` return promises and resolve once per request (a cached promise, so concurrent calls share it). `getUser()` is the only sync read.
3. **Session fixation and logout.** `login()` regenerates the session (new id and CSRF token); `logout()` cycles the remember token and invalidates the session. Keep both.
4. **Secrets are hashed or fingerprinted, and compared in constant time.** API token secrets are stored as SHA-256 (`hashToken`); the session keeps a SHA-256 fingerprint of the password hash, never the hash. Remember tokens, token hashes and fingerprints are compared with `timingSafeEqual` (`safeEqual`).
5. **No timing oracle for emails.** When no user matches the credentials, `AuthManager.dummyCheck()` still checks a hash. Keep it in every credential path (session and JWT guards).
6. **Never put passwords in events or errors.** Event payloads go through `withoutPasswords()`.
7. **Tokens never cross models.** The token guard checks `tokenable_type` against the loaded user's model class, whatever the provider, and refuses users that are not models.
8. **The JWT guard accepts only its configured algorithm** and requires `sub` and `exp`; `jose` is an optional peer, loaded on first use.
9. **Models are Proxies.** State that is not an attribute (the request's access token) lives in a `WeakMap`, never in a field of `Authenticatable`.
10. **Links leave on `app.url` and are printed only in debug.** Reset and verification links are built on `app.url` (`linkRoot()`), never the request's `Host`; production refuses without it. Until `@amphion/mail` exists, `deliverLink()` prints a link only with `app.debug` on outside production, and throws `E_LINK_DELIVERY_NOT_CONFIGURED` otherwise. Tests turn debug on.
11. **Reset tokens:** 64 random hex characters, stored as SHA-256, compared in constant time, one per email, expiring, deleted after use.
12. **Two-factor:** the secret is encrypted with the purpose `two-factor-secret`; recovery codes are stored as SHA-256 and removed with a conditional update (so a code works once under concurrency); the challenge records the user's model type; a TOTP code works once per user and time step (counted through the rate limiter's store). A challenge (`login` in the session) expires after 10 minutes.
13. **Passkeys:** owned polymorphically (`owner_type`, `owner_id`), and verification checks the loaded user's model class; challenges live in the session, work once and expire after 5 minutes; the relying party comes from config or `app.url` (production refuses the request's host); user verification is required, so a passkey login skips the TOTP challenge. The signature counter is stored and must grow. Tests use the software authenticator in `test/soft-authenticator.ts`, never mocks of `@simplewebauthn/server`.

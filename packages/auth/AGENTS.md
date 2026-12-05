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

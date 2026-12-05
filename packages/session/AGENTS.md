# @amphion/session: rules for agents

Sessions, flash data and CSRF protection. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Sessions belong to the request.** `StartSession` attaches the session to its `HttpContext` (`request-session.ts`, weak maps). Never keep a session, a handler built for a request, or a token in a singleton. `SessionManager` builds a handler per request.
2. **Ids are never chosen by the client.** An id must be 40 URL-safe characters (`isValidSessionId`), and an id the store does not know is replaced on `start()` (strict mode). The id cookie is encrypted through `response.cookie()`. Never log or return a session id.
3. **Regenerate on privilege changes.** `regenerate()` gives a new id and CSRF token; `invalidate()` also empties the session and deletes the old one. Login and logout code must call them.
4. **CSRF stays on by default.** `SessionServiceProvider` prepends `StartSession` and `ValidateCsrfToken` to the `web` group; apps opt out explicitly (`validateCsrfTokens({ except })`, or `middleware.web({ remove })`). A request the browser marks cross-site (`Sec-Fetch-Site`, `Origin`) is refused even with a valid token. Tokens are compared with `timingSafeEqual`.
5. **Never flash secrets back.** `password`, `password_confirmation` and `current_password` are never flashed as old input, and neither are `_token` and `_method`.
6. **Augmentations are defined once.** `augment.ts` adds members to `HttpContext`, `Request`, `Response` and `Exceptions`, and sets `ValidationException.browserRenderer`, guarded so a second import changes nothing. List new side-effect files in `package.json`'s `sideEffects`.
7. **Session data is JSON.** Handlers store `JSON.stringify()` output; document any value that does not survive it. A driver must treat unreadable stored data as no session.

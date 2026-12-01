# @amphion/http: rules for agents

The HTTP layer. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **No request data outside the request.** `HttpContext`, `Request` and `Response` live in the request scope (`RequestContext`). The router, the URL generator, the kernel and middleware configuration are singletons and must never keep a reference to a request. `UrlGenerator` reads the current request from the scope on every call. `tests/server.test.ts` fires 1,000 concurrent requests to check this; keep it passing.
2. **Parsers stay bought and behind our types.** Route matching goes through the `Matcher` interface (find-my-way today). Body parsing goes through `body-parser.ts` (qs, @fastify/busboy, secure-json-parse). Never hand-write a multipart or query-string parser.
3. **Every input has a limit.** A new way to read input gets a size or count limit in `config.ts`, with a safe default and a test that exceeds it. Bodies are read only after a route matches (POST forms excepted, for `_method`).
4. **Errors render where they happen.** `runPipeline()` renders an error into the response at the layer that threw, so outer middleware always see a response. Do not let `next()` reject.
5. **Nothing is written before the stack unwinds.** `Response` buffers status, headers and body until `flush()`. Only `response.raw` bypasses this.
6. **Redirects stay in the app.** `redirect().to()` and `back()` refuse other hosts; only `away()` may leave. Keep the tests for `//`, `/\`, `\` and control characters.
7. **Trust no proxy header by default.** `X-Forwarded-*` and `X-Request-Id` count only when the direct peer matches `trustProxy`.
8. **Read config as `unknown`.** Apps type their config, so `config.get()` inside this package returns the app's types. Assign to `unknown` (or cast) before comparing, or the playground type-check fails.
9. **Security middleware stays on by default.** `HandleCors` (closed until origins are listed) and `SecurityHeaders` are global in `MiddlewareConfig`'s constructor; turning one off must be an explicit `middleware.remove()`. Never default CORS to `*`.
10. **Cookies and signatures use the encryption package.** Encrypted cookies use the purpose `cookie:<name>` (see `support/encryption.ts`) and an expiry equal to `maxAge`; signed URLs use `MessageVerifier.signature()`/`check()`. Never compare a signature with `===`.
11. **Error output never carries secrets.** Logs print only the message, stack and causes (`formatError()`), never an error's other properties. The debug page gets headers through `redact()`, and Youch is imported only when a debug page is rendered.
12. **Laravel names.** New request, response and router methods use Laravel's name and behaviour. A deviation needs a reason in the docs (see `url()` instead of a `URL` facade).
13. **Lyre commands live in `src/commands/`** and are registered through `HttpServiceProvider`'s `commands` field as lazy loaders. In console mode (`app.runningInConsole()`) the provider still loads and compiles the routes but skips the eager `APP_KEY` check, so `route:list` and `key:generate` run without a key. Keep `router.toJSON()` and `route:types` output in step: `apps/playground/tests/lyre.test.ts` fails when `types/routes.ts` is out of date.

# Responses

## Returning values

What a handler returns becomes the response:

| Return value | Response |
| --- | --- |
| a string, or `SafeHtml` from `html` | HTML (`text/html; charset=utf-8`) |
| an object, array, number or boolean | JSON |
| a Buffer | binary (`application/octet-stream`) |
| `undefined`, `null` or the response itself | the response as built with `ctx.response` |
| an object with `toResponse(ctx)` (a `Responsable`, such as `inertia()`) | what `toResponse` writes, or returns |

```ts
Route.get('/', () => 'Hello')
Route.get('/user', () => ({ name: 'Ann' }))
```

## HTML

`html` is a tagged template that escapes every value put into it, like Blade's `{{ }}`. Lists are joined, `null`, `undefined` and `false` print nothing, and markup made by `html` (or marked with `raw()`, never for user input) is put in as it is:

```ts
import { html, Route } from '@amphion/http'

Route.get('/hello/{name}', ({ params }) => html`<h1>Hello, ${params.name}</h1>`)
```

Escaping protects text and quoted attribute values. It cannot make a value safe inside `<script>`, an unquoted attribute or a URL attribute such as `href` (`javascript:` stays a script). Pages are usually React components through [Inertia](./frontend.md); `html` is for root views and small responses.

## The response object

`ctx.response` builds the response. Nothing is written to the socket until the handler and every middleware have finished, so "after" middleware can still change it.

```ts
Route.get('/report', ({ response }) => {
  response
    .status(201)
    .header('X-Report', 'weekly')
    .withHeaders({ 'Cache-Control': 'no-store' })
    .json({ ok: true })
})
```

| Method | Meaning |
| --- | --- |
| `status(code)` | Sets the status. `statusCode` reads it |
| `header(name, value)` | Sets a header (a string, a number or a list) |
| `appendHeader(name, value)` | Adds a value, keeping the others (`Vary`, `Set-Cookie`) |
| `withHeaders(record)` | Sets several headers |
| `getHeader`, `hasHeader`, `removeHeader`, `getHeaders` | Read and change headers |
| `send(body, status?)` | A string as HTML, a Buffer as binary, a stream piped, anything else as JSON |
| `json(data, status?)` | JSON |
| `noContent(status = 204)` | No body |
| `stream(readable, status?)` | Pipes a stream |
| `file(path)` | A file shown in the browser, with its type from the extension |
| `download(path, name?)` | A file as a download, with a safe `Content-Disposition` for any name |

`response.raw` is Node's `ServerResponse`. Writing to it directly bypasses Amphion, including middleware that runs after the handler.

Every response carries an `X-Request-Id` header with the request's id.

## Cookies

`response.cookie()` sets an **encrypted** cookie, as Laravel encrypts cookies by default. The value can be anything JSON can hold:

```ts
response.cookie('cart', { items: [1, 2] })
response.cookie('remember', user.id, { maxAge: '30d' })
response.plainCookie('theme', 'dark', { httpOnly: false }) // readable by scripts
response.clearCookie('cart')
```

- **What the browser sees.** An encrypted cookie can be neither read nor changed by the browser. Its value is encrypted with the app key, AES-256-GCM, and bound to its name: a value copied into another cookie name does not decrypt.
- **`maxAge`.** The value also stops decrypting once `maxAge` has passed, even if the browser keeps the cookie longer. Read it with [`request.cookie()`](./requests#cookies).
- **Plain cookies.** `plainCookie()` sets the value as plain text. Use it only for values that scripts must read, or that are not worth protecting.
- **Setup.** Encrypted cookies need `EncryptionServiceProvider` and an `APP_KEY` ([encryption](./encryption)). Without them, `E_ENCRYPTION_NOT_REGISTERED` names the missing provider.

| Option | Default | |
| --- | --- | --- |
| `maxAge` | the session | Milliseconds or a duration such as `'2h'` |
| `expires` | none | A `Date`; prefer `maxAge` |
| `path` | `'/'` | |
| `domain` | the exact host | |
| `secure` | on in production and on HTTPS | `sameSite: 'none'` always sets it |
| `httpOnly` | `true` | Scripts cannot read the cookie |
| `sameSite` | `'lax'` | `'strict'`, `'lax'` or `'none'` |
| `partitioned`, `priority` | none | CHIPS partitioning and Chrome's priority |

The defaults can be changed in `config/http.ts` under `cookies`. A cookie larger than 4 KB, which browsers drop, throws `E_COOKIE_TOO_LARGE`. Cookies set before an error stay on the error response.

## Redirects

```ts
response.redirect('/dashboard') // 302 to a path
response.redirect().to('/dashboard', 301)
response.redirect().route('posts.show', { post: 1 }) // to a named route
response.redirect().back() // to the previous page, or '/'
response.redirect().refresh() // to the current URL
response.redirect().away('https://example.com') // to another site
```

`to()` and `back()` never leave your app. `back()` follows the `Referer` only when it points to this host, and otherwise goes to the fallback. `to()` with a URL on another host throws `E_UNSAFE_REDIRECT`, and so do tricks that browsers read as other hosts (`//evil.com`, `/\evil.com`, control characters). So a redirect built from user input, such as a `?next=` parameter, cannot send users to a phishing site. Use `away()` when sending users elsewhere is the point, and never pass it unchecked user input.

After a login, `redirect().intended('/dashboard')` goes to the page the user wanted before the login page (remembered by `redirect().guest('/login')`, which the [`auth` middleware](./authentication#protecting-routes) uses), or to the fallback.

With [sessions](./session), a redirect can carry flash data to the next page: `response.redirect().route('home').with('status', 'Saved!')`, plus `withErrors()` and `withInput()`. `back()` then also falls back to the last page of the session when there is no `Referer`.

## Aborting

`abort()` stops the request with an HTTP error, rendered by the exception handler:

<!-- fragment -->
```ts
import { abort, abortIf, abortUnless } from '@amphion/http'

abort(404)
abort(403, 'You cannot edit this post.')
abortIf(!post.published, 404)
abortUnless(user.isAdmin, 403)
abort(503, 'Down for maintenance.', { 'Retry-After': '120' })
```

The message is shown to the client, so never put internal details in it. `abort(404)` throws `NotFoundHttpException`; other statuses throw `HttpException`. Your own exception classes can extend `HttpException`, or any `Exception` from core with a `status`.

## Error responses

When a handler or middleware throws, the exception handler renders an error response. JSON clients get `{ "message": "...", "code": "E_..." }` and browsers get an HTML page. A 500 never shows its message or stack trace outside debug mode. See [error handling](./error-handling).
## Errors

| Code | Meaning |
| --- | --- |
| `E_UNSAFE_REDIRECT` | `redirect().to()` or `back()` was given a URL on another host; use `away()` |
| `E_COOKIE_TOO_LARGE` | A cookie with its attributes is larger than the 4 KB browsers accept |
| `E_ENCRYPTION_NOT_REGISTERED` | An encrypted cookie was used without `EncryptionServiceProvider` |

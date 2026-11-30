# Responses

## Returning values

What a handler returns becomes the response:

| Return value | Response |
| --- | --- |
| a string | HTML (`text/html; charset=utf-8`) |
| an object, array, number or boolean | JSON |
| a Buffer | binary (`application/octet-stream`) |
| `undefined`, `null` or the response itself | the response as built with `ctx.response` |

```ts
Route.get('/', () => 'Hello')
Route.get('/user', () => ({ name: 'Ann' }))
```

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

Laravel's `redirect()->with('status', ...)` flashes data to the session. It arrives with sessions in Phase 5.

## Aborting

`abort()` stops the request with an HTTP error, rendered by the exception handler:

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

When a handler or middleware throws, the exception handler renders an error response:

- The status is the error's `status` (400 to 599), or 500 for anything else.
- Clients that expect JSON get `{ "message": "...", "code": "E_..." }`. Browsers get an HTML page.
- A 500 never shows its message or stack trace, unless `app.debug` is `true` and the environment is not `production`. It shows the request id instead, which matches the `X-Request-Id` header and the log line, so a user can quote it to support.
- 5xx errors are logged to stderr; 4xx errors are not.
- An error with its own `render(ctx)` method renders itself, and one with `report()` logs itself.

Step C of Phase 2 adds `app/Exceptions/Handler.ts`, `withExceptions()` and a development error page with source frames.

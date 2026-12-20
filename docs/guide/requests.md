# Requests

## The HTTP context

Every route handler, controller action and middleware receives an `HttpContext`:

| Member | What it is |
| --- | --- |
| `request` | The incoming [request](#the-request) |
| `response` | The [response](./responses) being built |
| `params` | The route parameters; bound parameters hold their record |
| `route` | The matched route (`route.getName()`, `route.uri`) |
| `id` | The request id, also sent back as the `X-Request-Id` header |
| `container` | The application container |

Inside a request, `HttpContext`, `Request` and `Response` can also be injected (`static inject = [Request]`) or resolved (`resolve(HttpContext)`). They are request-scoped, so a singleton cannot depend on them (`E_SCOPED_IN_SINGLETON`). Resolving them outside a request throws `E_NO_REQUEST_SCOPE`.

## The request

### Path and method

```ts
request.method() // 'GET'; a POST form's _method field turns it into PUT, PATCH or DELETE
request.isMethod('post')
request.path() // 'admin/users/1' (no leading slash), or '/' for the root
request.url() // 'https://example.com/admin/users/1'
request.fullUrl() // with the query string
request.is('admin/*') // matches the path
request.routeIs('admin.*') // matches the route name
```

### Input

`input()` reads the query string and the body together. The body wins when both have a key. Nested fields (`user[address][city]=Paris`, or nested JSON) are read with dot paths:

```ts
request.input('name')
request.input('user.address.city', 'unknown')
request.input() // everything
request.query('page') // the query string only
request.all() // input plus uploaded files
request.only('name', 'email')
request.except('password')
request.has('name') // present, even if empty
request.filled('name') // present and not empty
request.missing('name')
request.boolean('remember') // '1', 'true', 'on' and 'yes' are true
request.integer('page', 1)
```

These methods are synchronous. The body has already been read by the time the route's middleware run.

### Bodies

| Content type | Parsed as |
| --- | --- |
| `application/json`, `*/*+json` | JSON, with `__proto__` and `constructor.prototype` keys refused (400) |
| `application/x-www-form-urlencoded` | Nested fields, with limits on depth and field count |
| `multipart/form-data` | Fields and [uploaded files](#files) |
| `text/plain` | A string (`request.body()`) |

Other content types are not read. Bodies must be UTF-8 and not compressed; anything else gets `415`.

For JSON and text bodies, `request.getContent()` returns the raw text, for checking webhook signatures. Routes that need the raw stream, such as large uploads or proxies, can skip parsing:

```ts
Route.post('/upload/raw', async ({ request }) => {
  for await (const chunk of request.stream()) {
    // ...
  }
}).withoutBodyParsing()
```

The body is read only after a route has matched, and only for `POST`, `PUT`, `PATCH` and `DELETE`. A request that ends in a 404 or 405 never has its body read. The exception is `POST` forms, which are read before routing so that `_method` can choose the route.

### Files

```ts
const avatar = request.file('avatar') // UploadedFile | UploadedFile[] | undefined
const photos = request.file('photos') // a list for fields named photos[]
request.hasFile('avatar')
request.files() // every file, by field
```

An uploaded file is written to a temporary file while the body is read. That file is deleted when the response finishes, so call `move()` to keep it:

<!-- fragment -->
```ts
import { UploadedFile } from '@amphion/http'

const avatar = request.file('avatar')
if (avatar instanceof UploadedFile) {
  const path = await avatar.move(app.storagePath('avatars')) // random name, e.g. 3f9a….png
  await avatar.move(app.storagePath('avatars'), `${user.id}.png`) // or your own name
}
```

| Member | Meaning |
| --- | --- |
| `clientName` | The file name the client sent, without folders |
| `type` | The MIME type the client sent |
| `size` | Bytes |
| `path` | Where the file is now |
| `clientExtension()` | The extension of `clientName` |
| `guessExtension()` | The usual extension for `type` |
| `hashName()` | A random name with that extension |
| `move(dir, name?)` | Moves the file. A given name is reduced to its last segment, so it cannot leave `dir` |

`clientName` and `type` come from the client and cannot be trusted. Check the content yourself when the type matters.

### Headers

```ts
request.header('X-Custom') // case-insensitive
request.header('X-Custom', 'fallback')
request.hasHeader('X-Custom')
request.headers() // all of them
request.bearerToken() // from Authorization: Bearer <token>
request.userAgent()
```

### Cookies

```ts
request.cookie('cart') // an encrypted cookie's value, or undefined
request.cookie('cart', { items: [] }) // with a fallback
request.cookies() // every encrypted cookie that decrypts
request.plainCookie('theme') // a plain cookie, as the client sent it
```

`cookie()` decrypts cookies set with [`response.cookie()`](./responses#cookies). A cookie that was changed, copied from another name or has expired gives the fallback, as if it were missing. `plainCookie()` returns the raw value, which the client can change freely.

### Content negotiation

```ts
request.accepts(['text/html', 'application/json']) // true if the client accepts either
request.prefers(['text/html', 'application/json']) // the one it prefers
request.wantsJson() // its first choice is JSON
request.expectsJson() // wantsJson(), or an AJAX request that accepts anything
request.ajax() // X-Requested-With: XMLHttpRequest
request.getPreferredLanguage(['en', 'de']) // from Accept-Language, else the first ('de-AT' matches 'de')
request.getLanguages() // every language the client accepts, best first
```

Error pages use `expectsJson()` to choose between JSON and HTML.

### Client address and proxies

```ts
request.ip()
request.ips() // client first
request.secure() // HTTPS
request.scheme() // 'https'
request.host() // 'example.com'
request.httpHost() // 'example.com:8443'
request.root() // 'https://example.com:8443'
```

By default the app trusts no proxy. `ip()` is the address of the socket, and `X-Forwarded-*` headers are ignored, because any client can send them. Behind Nginx or a load balancer, set `trustProxy`:

```ts
// config/http.ts
import { defineHttpConfig } from '@amphion/http'

export default defineHttpConfig({
  trustProxy: 'loopback', // or ['10.0.0.0/8', '192.168.1.5'], or a hop count such as 1
})
```

Trusted proxies are skipped from the right of `X-Forwarded-For` until the first address that is not a proxy, which is the client. `X-Forwarded-Proto` and `X-Forwarded-Host` are used only when the direct peer is trusted, and so is an incoming `X-Request-Id`. The keywords `loopback`, `private` and `linklocal` stand for the usual address ranges. `true` trusts every hop, which is only safe when nothing can reach the app except through the proxy.

## Limits

Every limit has a safe default and can be changed in `config/http.ts`. Sizes accept bytes or strings such as `'2mb'`; durations accept milliseconds or strings such as `'30s'`.

```ts
// config/http.ts
import { defineHttpConfig } from '@amphion/http'

export default defineHttpConfig({
  headersTimeout: '30s',
  requestTimeout: '2m',
  keepAliveTimeout: '5s',
  maxHeaderSize: '16kb',
  body: {
    json: { limit: '1mb' },
    form: { limit: '1mb', depth: 5, arrayLimit: 100, parameterLimit: 1000 },
    text: { limit: '1mb' },
    multipart: {
      limit: '20mb',
      maxFileSize: '10mb',
      maxFiles: 20,
      maxFields: 1000,
      maxFieldSize: '1mb',
    },
  },
})
```

| Setting | Default | When it is exceeded |
| --- | --- | --- |
| `headersTimeout` | 30 s | The connection is closed with `408` |
| `requestTimeout` | 2 min | The connection is closed with `408` |
| `keepAliveTimeout` | 5 s | Idle connections close. Behind a load balancer, set it above the balancer's idle timeout |
| `maxHeaderSize` | 16 KB | `431` |
| `body.*.limit` | 1 MB (multipart: 20 MB) | `413 E_REQUEST_TOO_LARGE` |
| `body.form.depth`, `parameterLimit`, `arrayLimit` | 5, 1000, 100 | `400 E_INVALID_BODY` |
| `body.multipart.maxFileSize`, `maxFiles`, `maxFields`, `maxFieldSize` | 10 MB, 20, 1000, 1 MB | `413` |

Input is also cleaned, like Laravel's `TrimStrings` and `ConvertEmptyStringsToNull` middleware:
- strings in the query string and in JSON, form and multipart bodies are trimmed;
- empty strings become `null`.

Fields named `password`, `password_confirmation` and `current_password` are never trimmed. The raw content (`getContent()`) and text bodies are left as sent.

```ts
// config/http.ts
import { defineHttpConfig } from '@amphion/http'

export default defineHttpConfig({
  input: { trimStrings: true, convertEmptyStringsToNull: true, dontTrim: ['password', 'secret_answer'] },
})
```

A body that declares a size over its limit is refused before it is read. A body slightly over its limit is read and discarded, up to 256 KB more, so the client can read the `413` response. Anything larger gets the `413` with `Connection: close`.

## Errors

| Code | Meaning |
| --- | --- |
| `E_REQUEST_TOO_LARGE` | 413: the body, a file or a field is over its limit |
| `E_INVALID_JSON` | 400: the JSON body cannot be parsed, or tries to set `__proto__` |
| `E_INVALID_BODY` | 400: a form is nested too deeply, has too many fields, or the multipart body is broken |
| `E_UNSUPPORTED_MEDIA_TYPE` | 415: the body is compressed or not UTF-8 |

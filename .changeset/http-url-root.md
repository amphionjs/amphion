---
'@amphion/http': minor
---

`route()` and `signedRoute()` take a `root` option (such as `app.url` for links sent by email, instead of the request's `Host`), and the redirector has Laravel's `getIntendedUrl()`.

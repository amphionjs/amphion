---
'@amphion/http': minor
---

Added `url().previous()`, and `redirect().back()` now falls back to the session's last page when there is no `Referer`. The app's `withMiddleware()` now runs after every provider's `register()` and before any `boot()`, so it can remove middleware a package added.

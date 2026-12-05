---
'@amphion/http': minor
---

Added rate limiting: `RateLimiter` (named limiters with `Limit`, and `attempt`, `hit`, `tooManyAttempts`, `availableIn`, `clear`), and the `throttle` middleware, which counts atomically before comparing. Added `redirect().guest()`, `intended()` and `setIntendedUrl()`, and `router.substituteBindings()`.

---
'@amphion/http': patch
---

Fixed "union type too complex" errors from `route()`, `redirect().route()` and `temporarySignedRoute()` in apps with many typed routes.

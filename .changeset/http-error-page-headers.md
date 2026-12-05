---
'@amphion/http': minor
---

Responses send `Cross-Origin-Resource-Policy: same-origin` by default (`headers.crossOriginResourcePolicy` changes it), and error pages add `base-uri 'none'`, `form-action 'none'` and `frame-ancestors 'self'` to their Content Security Policy, so other sites cannot frame them.

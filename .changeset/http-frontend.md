---
'@amphion/http': minor
---

For the frontend: `ServeStaticFiles` serves `public/` (global middleware, `static` in `config/http.ts`), a CSP nonce per response (`response.cspNonce()`, `cspNonce()`) that `SecurityHeaders` adds to `script-src` and `style-src`, `SecurityHeaders.contribute()` for extra sources, the escaping `html` template (`html`, `raw`, `SafeHtml`, `escapeHtml`), `Responsable` return values (`toResponse(ctx)`), and `request.getPreferredLanguage()` / `getLanguages()`.

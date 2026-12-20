---
'@amphion/core': minor
---

`app.getLocale()`, `setLocale()`, `isLocale()` and `getFallbackLocale()`, from `app.locale` and `app.fallbackLocale` in `config/app.ts`. Inside a request, `setLocale()` changes only that request. A locale that is not a language tag throws `E_INVALID_LOCALE`.

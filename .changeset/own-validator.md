---
'@amphion/validator': minor
---

Amphion's own validator replaces VineJS: Laravel's rules as typed fluent schemas (`v.object({ email: v.string().email().max(255).unique('users') })`), required by default with `nullable()`, `sometimes()`, `default()` and the `required*` / `prohibited*` conditions, Laravel's English messages under the same keys, file rules that read the file's bytes, closure and class rules, `v.macro()`, and Standard Schema both ways. `vine` is no longer exported; use `v`.

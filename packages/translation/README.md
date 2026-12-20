# @amphion/translation

Translations, like Laravel's translator, with [ICU messages](https://formatjs.github.io/docs/core-concepts/icu-syntax/) through `intl-messageformat`: plurals, `select` and number and date formats in every language. `__()`, `trans()`, `trans_choice()` and the `Lang` facade read `lang/<locale>/<group>.json` (or `.ts`) and `lang/<locale>.json`, with a fallback locale. The locale is per request (`app().setLocale('de')` never changes another user's language), and the validator's, auth's and the paginator's messages follow it.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { __, trans_choice } from '@amphion/translation'

__('messages.welcome', { name: 'Ada' }) // "Willkommen, Ada!" in lang/de/messages.json
trans_choice('messages.apples', 3) // "{count, plural, one {# Apfel} other {# Äpfel}}" → "3 Äpfel"
```

`node lyre.ts lang:publish` copies Laravel's English messages (validation, auth, passwords, pagination) into `lang/en/`.

Read the guide: [localization](https://github.com/amphionjs/amphion/blob/master/docs/guide/localization.md).

> **Status: alpha.** Not released yet: first release in v0.5.

## License

MIT

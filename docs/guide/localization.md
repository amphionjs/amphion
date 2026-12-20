# Localization

`@amphion/translation` translates messages, like Laravel's translator, with one change: messages use [ICU MessageFormat](https://formatjs.github.io/docs/core-concepts/icu-syntax/) (through `intl-messageformat`), so plurals, `select` and number or date formats work in every language:

```json
{
  "welcome": "Welcome, {name}!",
  "apples": "{count, plural, =0 {No apples} one {# apple} other {# apples}}",
  "price": "Price: {amount, number, ::currency/EUR}"
}
```

Laravel's `:name` placeholders and `|` plurals are not supported: ICU does all they do, and also `select` (by gender, by role) and inline formats.

## Translation files

Messages live in `lang/`:

- `lang/<locale>/<group>.json` (or `.ts`, default-exporting the object): `__('messages.welcome')` reads `welcome` in `lang/de/messages.json`. Keys may nest: `__('messages.nav.home')`.
- `lang/<locale>.json`: keys that are the English text itself. `__('Welcome back')` prints `Welcome back` until `lang/de.json` translates it.

A key missing in the current locale comes from the fallback locale; a key missing everywhere is returned as it is (formatted, so `{name}` is still filled in).

Amphion ships Laravel's English messages for validation, authentication, password resets and pagination. `node lyre.ts lang:publish` copies them into `lang/en/` to change them or to start a translation (`--force` replaces files you changed, `--existing` updates only the ones you have).

## Translating

```ts
import { __, Lang, trans_choice } from '@amphion/translation'

export function greet(name: string, apples: number): string[] {
  return [
    __('messages.welcome', { name }),
    trans_choice('messages.apples', apples), // the count is {count}
    Lang.get('messages.welcome', { name }, 'de'), // in another locale
    String(Lang.has('messages.missing')),
  ]
}
```

`Lang.group('ui')` returns a whole file, unformatted, to hand a page its strings as a prop. Packages add their own messages with `Lang.addNamespace('shop', dir)`; an app overrides them in `lang/vendor/shop/<locale>/`.

## The locale

The locale is `app.locale` in `config/app.ts`, with `app.fallbackLocale` (both `en` by default). `app().setLocale('de')` changes it **for the current request only**: Laravel's `App::setLocale()` changes the whole app, which is safe in PHP, where each request has its own process, but would switch the language of every user in Node. Outside a request (a console command), it changes the app's default.

A middleware usually picks it, from the user's choice or the browser:

```ts
// app/Http/Middleware/SetLocale.ts
import { app } from '@amphion/core'
import type { HttpContext, NextFn } from '@amphion/http'

export default class SetLocale {
  async handle(ctx: HttpContext, next: NextFn): Promise<void> {
    const available = ['en', 'de']
    const chosen = ctx.session.get<string | null>('locale', null)
    const locale =
      chosen !== null && available.includes(chosen)
        ? chosen
        : ctx.request.getPreferredLanguage(available)
    if (locale !== undefined) app().setLocale(locale)
    await next()
  }
}
```

`request.getPreferredLanguage(['en', 'de'])` picks from `Accept-Language` (with its q-values; `de-AT` matches `de`), or the first of the list. `request.getLanguages()` lists what the browser accepts. A locale is a language tag such as `de` or `pt-BR`: anything else throws `E_INVALID_LOCALE`, since locales become part of file paths.

## Validation and other messages

When `TranslationServiceProvider` is registered, the framework's own messages follow the locale:

- validation messages: `lang/<locale>/validation.json`, with field names under `attributes` and messages for one field under `custom` (`custom.email.required`), as in Laravel;
- `ValidationException`'s summary ("The given data was invalid.", "(and 2 more errors)") from `lang/<locale>.json`;
- the password broker's messages (`lang/<locale>/passwords.json`), and the pagination links' labels (`pagination.json`).

`auth.failed` and `auth.password` are there for your login code: `throw new ValidationException({ email: [__('auth.failed')] })`.

## In React pages

Pages get their strings as props, translated on the server: share a group from `HandleInertiaRequests` (`t: Lang.group('ui')`), or pass a formatted message (`greeting: __('ui.greeting', { name })`). Translating inside components, with a `useTrans()` hook, is planned.

## Errors

| Code | Meaning |
| --- | --- |
| `E_INVALID_LOCALE` | A locale that is not a language tag |
| `E_INVALID_TRANSLATION_FILE` | A translation file that is not an object of messages (a `.ts` file default-exports one) |
| `E_TRANSLATION_NOT_REGISTERED` | `__()`, `trans()` or `Lang` was used before `TranslationServiceProvider` was registered |

import { Application, Exception } from '@amphion/core'
import { type TranslationParams, Translator } from './translator.ts'

/** The translator is used before `TranslationServiceProvider` registered it. */
export class TranslationNotRegisteredException extends Exception {
  static override code: string | undefined = 'E_TRANSLATION_NOT_REGISTERED'
  static override help: string | undefined =
    'Add TranslationServiceProvider to bootstrap/providers.ts.'
}

function translator(): Translator {
  const app = Application.getInstance()
  if (!app?.bound(Translator)) {
    throw new TranslationNotRegisteredException('Translations are not available.')
  }
  return app.make(Translator)
}

/**
 * The translator, like Laravel's `Lang` facade: `Lang.get('auth.failed')`,
 * `Lang.choice('cart.items', 3)`, `Lang.has('messages.hello')`.
 */
export const Lang: Translator = new Proxy({} as Translator, {
  get(_target, property) {
    const instance = translator()
    const value = Reflect.get(instance, property, instance) as unknown
    return typeof value === 'function' ? value.bind(instance) : value
  },
})

/**
 * Translates a key in the current locale: `__('auth.failed')`, `__('Welcome back, {name}',
 * { name })`. A missing key is returned as it is (formatted), like Laravel's `__()`.
 */
export function __(key: string, params?: TranslationParams, locale?: string): string {
  return translator().get(key, params, locale)
}

/** Laravel's `trans()`: the same as {@link __}. */
export function trans(key: string, params?: TranslationParams, locale?: string): string {
  return translator().get(key, params, locale)
}

/**
 * Laravel's `trans_choice()`: a message with a count, for ICU's `plural`:
 * `trans_choice('cart.items', 3)` formats `{count, plural, one {# item} other {# items}}`.
 */
export function trans_choice(
  key: string,
  count: number,
  params?: TranslationParams,
  locale?: string,
): string {
  return translator().choice(key, count, params, locale)
}

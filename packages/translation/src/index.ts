/**
 * @amphion/translation: translations with ICU messages (intl-messageformat), the `Lang` facade,
 * `__()`, `trans()`, `trans_choice()` and `lyre lang:publish`. The locale is the app's, per
 * request (`app.setLocale()`).
 */
export {
  __,
  Lang,
  TranslationNotRegisteredException,
  trans,
  trans_choice,
} from './helpers.ts'
export { TRANSLATOR_KEY, TranslationServiceProvider, type TranslatorHook } from './provider.ts'
export {
  DEFAULT_LANG_PATH,
  InvalidTranslationFileException,
  type TranslationLines,
  type TranslationParams,
  Translator,
  type TranslatorOptions,
} from './translator.ts'

import type { CommandEntry } from '@amphion/cli'
import { ServiceProvider } from '@amphion/core'
import { DEFAULT_LANG_PATH, type TranslationParams, Translator } from './translator.ts'

/**
 * The key other packages find the translator under, without depending on this package. The
 * validator, auth's password messages and the paginator's labels look their messages up here.
 */
export const TRANSLATOR_KEY: unique symbol = Symbol.for('amphion.translation.translator')

/** What other packages call: a message, or `undefined` when there is none. */
export interface TranslatorHook {
  translate(key: string, params: TranslationParams): string | undefined
}

/**
 * Registers the {@link Translator}: this package's English messages, overridden by the app's
 * `lang/` folder, in the current request's locale (`app.setLocale()`).
 *
 * It is a singleton that reads the locale on each call, so it works in requests, jobs and
 * console commands alike.
 */
export class TranslationServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [() => import('./commands/lang-publish.ts')]

  register(): void {
    const app = this.app
    app.singleton(
      Translator,
      () => new Translator({ paths: [DEFAULT_LANG_PATH, app.makePath('lang')] }),
    )
    app.singleton(TRANSLATOR_KEY, (): TranslatorHook => {
      const translator = app.make(Translator)
      return {
        translate: (key, params) => (translator.has(key) ? translator.get(key, params) : undefined),
      }
    })
  }
}

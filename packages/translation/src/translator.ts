import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Application, Exception, InvalidLocaleException } from '@amphion/core'
import { IntlMessageFormat } from 'intl-messageformat'

const require = createRequire(import.meta.url)

/** Values for a message's `{placeholders}`. Lists are joined with `, `. */
export type TranslationParams = Readonly<Record<string, unknown>>

/** A translation file's contents: messages, possibly nested. */
export interface TranslationLines {
  readonly [key: string]: string | TranslationLines
}

/** A translation file that is not an object of strings. */
export class InvalidTranslationFileException extends Exception {
  static override code: string | undefined = 'E_INVALID_TRANSLATION_FILE'
  static override help: string | undefined =
    'A translation file holds an object of messages: { "failed": "These credentials do not match our records." }. A .ts file default-exports it.'
}

/** Options for {@link Translator}. */
export interface TranslatorOptions {
  /**
   * Folders with `<locale>/<group>.json|.ts` and `<locale>.json` files, lowest priority first.
   * Default: this package's English messages, then the app's `lang/`.
   */
  paths: readonly string[]
  /** The current locale. Default: the app's (`app.getLocale()`), else `en`. */
  locale?: () => string
  /** Used when the current locale has no message for a key. Default: the app's, else `en`. */
  fallbackLocale?: () => string
}

/** A language tag; it becomes part of a file path, so it is checked like `app.setLocale()`. */
const LOCALE_PATTERN = /^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*$/

/** The English messages this package ships: `validation`, `auth`, `passwords`, `pagination`. */
export const DEFAULT_LANG_PATH: string = join(import.meta.dirname, '..', 'lang')

/**
 * Looks up and formats translated messages, like Laravel's translator, with ICU MessageFormat
 * instead of Laravel's `:name` and `|` plurals:
 *
 * ```json
 * // lang/de/messages.json
 * { "apples": "{count, plural, one {# Apfel} other {# Äpfel}}", "hello": "Hallo, {name}!" }
 * ```
 *
 * - `get('messages.hello', { name })`: group `messages`, key `hello`, from
 *   `lang/<locale>/messages.json` (or `.ts`, which default-exports the object).
 * - `get('Welcome back')`: a key with no group is looked up in `lang/<locale>.json` first, and
 *   is its own English text when missing.
 * - `get('auth::messages.hello')`: a package's messages, added with {@link addNamespace}; an app
 *   overrides them in `lang/vendor/auth/<locale>/messages.json`.
 *
 * A key missing in the current locale comes from the fallback locale, then is returned as is.
 * Files are read on first use and cached. `node --watch` (`lyre serve`) restarts the server when
 * one changes, because they are loaded with `require()`.
 */
export class Translator {
  readonly #paths: readonly string[]
  readonly #locale: () => string
  readonly #fallback: () => string
  readonly #namespaces = new Map<string, string>()
  readonly #loaded = new Map<string, TranslationLines>()
  readonly #formats = new Map<string, IntlMessageFormat>()
  readonly #extra = new Map<string, Record<string, string>>()

  constructor(options: TranslatorOptions) {
    this.#paths = options.paths
    this.#locale = options.locale ?? (() => Application.getInstance()?.getLocale() ?? 'en')
    this.#fallback =
      options.fallbackLocale ?? (() => Application.getInstance()?.getFallbackLocale() ?? 'en')
  }

  /** The current locale. */
  getLocale(): string {
    return this.#locale()
  }

  /** The fallback locale. */
  getFallback(): string {
    return this.#fallback()
  }

  /** Adds a package's messages: `addNamespace('auth', dir)` makes `auth::group.key` work. */
  addNamespace(namespace: string, path: string): this {
    this.#namespaces.set(namespace, path)
    return this
  }

  /**
   * Adds messages at runtime: `addLines({ 'messages.hello': 'Hi, {name}' }, 'en')`. They win over
   * the files.
   */
  addLines(lines: Readonly<Record<string, string>>, locale: string, namespace = '*'): this {
    const key = `${namespace}\0${locale}`
    this.#extra.set(key, { ...this.#extra.get(key), ...lines })
    return this
  }

  /** True when a message exists for the key in the locale (or the fallback locale). */
  has(key: string, locale?: string, fallback = true): boolean {
    return this.#find(key, locale, fallback) !== undefined
  }

  /**
   * The message for `key`, formatted with `params`. When there is none, the key itself (so
   * `get('Welcome back')` prints `Welcome back` until it is translated).
   */
  get(key: string, params: TranslationParams = {}, locale?: string): string {
    const found = this.#find(key, locale, true)
    if (found === undefined) return this.#format(key, params, locale ?? this.getLocale())
    return this.#format(found.message, params, found.locale)
  }

  /**
   * A message that depends on a count, written with ICU's `plural`:
   * `choice('cart.items', 3)` formats `{count, plural, one {# item} other {# items}}` with
   * `count: 3`.
   */
  choice(key: string, count: number, params: TranslationParams = {}, locale?: string): string {
    return this.get(key, { count, ...params }, locale)
  }

  /**
   * A whole group, unformatted: `group('ui')` returns the object in `lang/<locale>/ui.json`,
   * merged over the fallback locale's. Useful to hand a page its strings.
   */
  group(name: string, locale?: string): TranslationLines {
    const [namespace, group] = splitNamespace(name)
    const current = this.#checkedLocale(locale ?? this.getLocale())
    const fallback = this.#checkedLocale(this.getFallback())
    const base = fallback === current ? {} : this.#load(namespace, fallback, group)
    return deepMerge(base, this.#load(namespace, current, group))
  }

  /** Forgets every loaded file and compiled message. */
  flush(): void {
    this.#loaded.clear()
    this.#formats.clear()
  }

  #find(
    key: string,
    locale: string | undefined,
    fallback: boolean,
  ): { message: string; locale: string } | undefined {
    const locales = [this.#checkedLocale(locale ?? this.getLocale())]
    if (fallback) {
      const second = this.#checkedLocale(this.getFallback())
      if (second !== locales[0]) locales.push(second)
    }
    const [namespace, rest] = splitNamespace(key)
    for (const current of locales) {
      const extra = this.#extra.get(`${namespace}\0${current}`)?.[rest]
      if (extra !== undefined) return { message: extra, locale: current }
      if (namespace === '*') {
        const json = this.#load('*', current, '*')[rest]
        if (typeof json === 'string') return { message: json, locale: current }
      }
      const dot = rest.indexOf('.')
      if (dot === -1) continue
      const lines = this.#load(namespace, current, rest.slice(0, dot))
      const message = lookup(lines, rest.slice(dot + 1).split('.'))
      if (typeof message === 'string') return { message, locale: current }
    }
    return undefined
  }

  #format(message: string, params: TranslationParams, locale: string): string {
    if (!message.includes('{')) return message
    const values: Record<string, unknown> = {}
    for (const [name, value] of Object.entries(params)) {
      values[name] = Array.isArray(value) ? value.join(', ') : value
    }
    const cacheKey = `${locale}\0${message}`
    let format = this.#formats.get(cacheKey)
    if (format === undefined) {
      try {
        format = new IntlMessageFormat(message, locale.replace(/_/g, '-'), undefined, {
          ignoreTag: true,
        })
      } catch {
        // Not valid ICU (a stray brace): fill the simple {placeholders} and keep the rest.
        return replacePlaceholders(message, values)
      }
      this.#formats.set(cacheKey, format)
    }
    try {
      const result = format.format(values as Record<string, never>)
      return typeof result === 'string' ? result : String(result)
    } catch {
      // A value is missing: keep its {placeholder}, as Laravel keeps :name.
      return replacePlaceholders(message, values)
    }
  }

  /** One file's messages: a group (`auth`), or `*` for `<locale>.json`. Cached. */
  #load(namespace: string, locale: string, group: string): TranslationLines {
    const cacheKey = `${namespace}\0${locale}\0${group}`
    const cached = this.#loaded.get(cacheKey)
    if (cached !== undefined) return cached
    if (group !== '*' && !/^[\w-]+$/.test(group)) return {}
    if (namespace !== '*' && !/^[\w-]+$/.test(namespace)) return {}

    let lines: TranslationLines = {}
    const folders =
      namespace === '*'
        ? this.#paths
        : [
            ...(this.#namespaces.has(namespace) ? [this.#namespaces.get(namespace) as string] : []),
            ...this.#paths.map((path) => join(path, 'vendor', namespace)),
          ]
    for (const folder of folders) {
      const base = group === '*' ? join(folder, locale) : join(folder, locale, group)
      for (const extension of ['.json', '.ts', '.js']) {
        const file = base + extension
        if (!existsSync(file)) continue
        lines = deepMerge(lines, readLines(file))
        break
      }
    }
    this.#loaded.set(cacheKey, lines)
    return lines
  }

  #checkedLocale(locale: string): string {
    if (!LOCALE_PATTERN.test(locale)) {
      throw new InvalidLocaleException(`"${locale.slice(0, 40)}" is not a valid locale.`)
    }
    return locale
  }
}

function readLines(file: string): TranslationLines {
  const loaded = require(file) as unknown
  const lines = file.endsWith('.json')
    ? loaded
    : (loaded as { default?: unknown } | undefined)?.default
  if (typeof lines !== 'object' || lines === null || Array.isArray(lines)) {
    throw new InvalidTranslationFileException(`${file} does not hold an object of messages.`)
  }
  return lines as TranslationLines
}

/** `ns::rest` → [ns, rest]; no namespace → ['*', key]. */
function splitNamespace(key: string): [string, string] {
  const mark = key.indexOf('::')
  return mark === -1 ? ['*', key] : [key.slice(0, mark), key.slice(mark + 2)]
}

/**
 * Walks nested messages. At each level the longest matching key wins, so flat keys with dots
 * (`attributes: { "items.*.name": "item name" }`) are found as well as nested ones.
 */
function lookup(lines: TranslationLines, segments: readonly string[]): unknown {
  if (segments.length === 0) return lines
  for (let end = segments.length; end > 0; end--) {
    const key = segments.slice(0, end).join('.')
    if (!Object.hasOwn(lines, key)) continue
    const value = lines[key]
    if (end === segments.length) return value
    if (typeof value === 'object') {
      const found = lookup(value, segments.slice(end))
      if (found !== undefined) return found
    }
  }
  return undefined
}

function deepMerge(base: TranslationLines, over: TranslationLines): TranslationLines {
  const result: Record<string, string | TranslationLines> = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const current = result[key]
    result[key] =
      typeof value === 'object' && typeof current === 'object' ? deepMerge(current, value) : value
  }
  return result
}

function replacePlaceholders(message: string, values: Record<string, unknown>): string {
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  )
}

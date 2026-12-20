import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lyre } from '@amphion/cli'
import { Application, Container, InvalidLocaleException, RequestContext } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import {
  __,
  DEFAULT_LANG_PATH,
  InvalidTranslationFileException,
  Lang,
  TRANSLATOR_KEY,
  TranslationNotRegisteredException,
  TranslationServiceProvider,
  Translator,
  type TranslatorHook,
  trans,
  trans_choice,
} from '../src/index.ts'

const fixtures = join(import.meta.dirname, 'fixtures')
const appLang = join(fixtures, 'app', 'lang')
const dirs: string[] = []

afterEach(() => {
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function translator(locale = 'en', fallback = 'en'): Translator {
  return new Translator({
    paths: [DEFAULT_LANG_PATH, appLang],
    locale: () => locale,
    fallbackLocale: () => fallback,
  })
}

describe('Translator', () => {
  it('formats ICU messages: placeholders, plurals, numbers', () => {
    const de = translator('de')
    expect(de.get('messages.hello', { name: 'Nima' })).toBe('Hallo, Nima!')
    expect(de.choice('messages.apples', 0)).toBe('Keine Äpfel')
    expect(de.choice('messages.apples', 1)).toBe('1 Apfel')
    expect(de.choice('messages.apples', 1234)).toBe('1.234 Äpfel')
    expect(de.get('messages.price', { amount: 9.5 })).toBe('Preis: 9,50\u00a0€')
    expect(translator('en').choice('messages.apples', 2)).toBe('2 apples')
  })

  it('falls back to the fallback locale, then to the key itself', () => {
    const de = translator('de')
    expect(de.get('messages.only_english')).toBe('Only in English')
    expect(de.has('messages.only_english')).toBe(true)
    expect(de.has('messages.only_english', 'de', false)).toBe(false)
    expect(de.get('messages.missing')).toBe('messages.missing')
    expect(de.get('Nothing here, {name}', { name: 'x' })).toBe('Nothing here, x')
  })

  it('reads lang/<locale>.json for keys that are English sentences', () => {
    expect(translator('de').get('Welcome back')).toBe('Willkommen zurück')
    expect(translator('en').get('Welcome back')).toBe('Welcome back')
  })

  it('reads nested keys, flat keys with dots, .ts files and groups', () => {
    const de = translator('de')
    expect(de.get('messages.nested.deep.key')).toBe('Tief')
    expect(de.get('validation.attributes.items.*.name')).toBe('Artikelname')
    expect(de.get('ui.nav.login')).toBe('Anmelden')
    expect(de.get('ui.nav.home')).toBe('Home')
    expect(de.group('ui')).toEqual({ nav: { home: 'Home', login: 'Anmelden' } })
  })

  it("merges the app's messages over the package's English ones", () => {
    const en = translator('en')
    expect(en.get('auth.failed')).toBe('These credentials do not match our records.')
    expect(en.get('validation.required', { attribute: 'name' })).toBe('The name field is required.')
    const de = translator('de')
    expect(de.get('validation.required', { attribute: 'Name' })).toBe(
      'Name muss ausgefüllt werden.',
    )
    // Not translated in the app's de/validation.json: English from the package.
    expect(de.get('validation.email', { attribute: 'E-Mail' })).toBe(
      'The E-Mail field must be a valid email address.',
    )
  })

  it('reads namespaces, which the app overrides in lang/vendor/<ns>', () => {
    const de = translator('de').addNamespace('shop', join(fixtures, 'shop-lang'))
    expect(de.get('shop::messages.cart')).toBe('Dein Warenkorb')
    expect(de.get('shop::messages.checkout')).toBe('Bezahlen')
    expect(
      translator('en')
        .addNamespace('shop', join(fixtures, 'shop-lang'))
        .get('shop::messages.checkout'),
    ).toBe('Checkout')
  })

  it('takes lines added at runtime over the files', () => {
    const de = translator('de').addLines({ 'messages.hello': 'Servus, {name}' }, 'de')
    expect(de.get('messages.hello', { name: 'Ana' })).toBe('Servus, Ana')
  })

  it('keeps placeholders it has no value for, joins lists, and survives bad ICU and tags', () => {
    const en = translator('en')
    expect(en.get('messages.hello')).toBe('Hello, {name}!')
    expect(en.get('messages.list', { values: ['a', 'b'] })).toBe('Pick one of a, b')
    expect(en.get('messages.broken')).toBe('A stray { brace')
    expect(en.get('messages.tagged', { name: 'x' })).toBe('Use <b>bold</b>, x')
  })

  it('refuses locales and groups that are not names, since they become file paths', () => {
    expect(() => translator('../../etc').get('messages.hello')).toThrow(InvalidLocaleException)
    const en = translator('en')
    expect(en.get('../app/lang/en/messages.hello')).toBe('../app/lang/en/messages.hello')
    expect(en.get('x::y.z')).toBe('x::y.z')
    expect(en.get('../../x::y.z')).toBe('../../x::y.z')
  })

  it('refuses a file that is not an object of messages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'amphion-lang-'))
    dirs.push(dir)
    cpSync(appLang, dir, { recursive: true })
    writeFileSync(join(dir, 'en', 'bad.json'), '["not", "an", "object"]')
    const bad = new Translator({ paths: [dir], locale: () => 'en', fallbackLocale: () => 'en' })
    expect(() => bad.get('bad.key')).toThrow(InvalidTranslationFileException)
  })
})

describe('TranslationServiceProvider', () => {
  async function boot(): Promise<Application> {
    const app = Application.configure({
      basePath: join(fixtures, 'app'),
      config: { app: { locale: 'en', fallbackLocale: 'en' } },
    })
      .withProviders([TranslationServiceProvider])
      .create()
    await app.boot()
    return app
  }

  it('translates in the locale of each request, and outside requests', async () => {
    const app = await boot()
    const results = await Promise.all([
      RequestContext.run(async () => {
        app.setLocale('de')
        await new Promise((resolve) => setTimeout(resolve, 5))
        return __('messages.hello', { name: 'A' })
      }),
      RequestContext.run(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        return trans('messages.hello', { name: 'B' })
      }),
    ])
    expect(results).toEqual(['Hallo, A!', 'Hello, B!'])
    expect(trans_choice('messages.apples', 3)).toBe('3 apples')
    expect(Lang.get('auth.failed', {}, 'de')).toBe('These credentials do not match our records.')
  })

  it('answers the hook other packages use, with undefined for missing keys', async () => {
    const app = await boot()
    const hook = app.make(TRANSLATOR_KEY) as TranslatorHook
    app.setLocale('de')
    expect(hook.translate('validation.custom.email.email', {})).toBe(
      'Bitte gib eine gültige E-Mail-Adresse ein.',
    )
    expect(hook.translate('passwords.sent', {})).toBe(
      'Wir haben dir einen Link zum Zurücksetzen des Passworts geschickt.',
    )
    expect(hook.translate('validation.custom.name.required', {})).toBeUndefined()
    expect(hook.translate('pagination.next', {})).toBe('Next &raquo;')
  })

  it('throws a clear error when the provider is missing', () => {
    expect(() => __('x')).toThrow(TranslationNotRegisteredException)
  })
})

describe('lyre lang:publish', () => {
  it("copies the English files into the app's lang/en, keeping existing ones unless --force", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'amphion-lang-'))
    dirs.push(dir)
    const app = Application.configure({ basePath: dir })
      .withProviders([TranslationServiceProvider])
      .create()
    const first = await Lyre.call(app, 'lang:publish --json')
    expect(first.exitCode).toBe(0)
    expect(JSON.parse(first.output).published).toEqual([
      'lang/en/auth.json',
      'lang/en/pagination.json',
      'lang/en/passwords.json',
      'lang/en/validation.json',
    ])
    expect(readFileSync(join(dir, 'lang/en/auth.json'), 'utf8')).toBe(
      readFileSync(join(DEFAULT_LANG_PATH, 'en/auth.json'), 'utf8'),
    )
    writeFileSync(join(dir, 'lang/en/auth.json'), '{"failed":"Mine"}')
    Container.setInstance(undefined)
    const again = Application.configure({ basePath: dir })
      .withProviders([TranslationServiceProvider])
      .create()
    const second = JSON.parse((await Lyre.call(again, 'lang:publish --json')).output)
    expect(second.skipped).toHaveLength(4)
    expect(readFileSync(join(dir, 'lang/en/auth.json'), 'utf8')).toBe('{"failed":"Mine"}')
    Container.setInstance(undefined)
    const forced = Application.configure({ basePath: dir })
      .withProviders([TranslationServiceProvider])
      .create()
    await Lyre.call(forced, 'lang:publish --force')
    expect(readFileSync(join(dir, 'lang/en/auth.json'), 'utf8')).toContain('These credentials')
    expect(existsSync(join(dir, 'lang/en/validation.json'))).toBe(true)
  })
})

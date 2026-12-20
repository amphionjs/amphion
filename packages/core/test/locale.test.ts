import { afterEach, describe, expect, it } from 'vitest'
import { Application, Container, InvalidLocaleException, RequestContext } from '../src/index.ts'

afterEach(() => {
  Container.setInstance(undefined)
})

function make(config: Record<string, unknown> = {}): Application {
  return Application.configure({ basePath: '/srv/app', config }).create()
}

describe('locale', () => {
  it('defaults to en, or to app.locale and app.fallbackLocale from config', () => {
    expect(make().getLocale()).toBe('en')
    expect(make().getFallbackLocale()).toBe('en')
    const app = make({ app: { locale: 'de', fallbackLocale: 'fr' } })
    expect(app.getLocale()).toBe('de')
    expect(app.isLocale('de')).toBe(true)
    expect(app.getFallbackLocale()).toBe('fr')
  })

  it('changes the app default outside a request', () => {
    const app = make()
    app.setLocale('pt-BR')
    expect(app.getLocale()).toBe('pt-BR')
  })

  it('changes only the current request inside one', async () => {
    const app = make()
    const seen: string[] = []
    await Promise.all([
      RequestContext.run(async () => {
        app.setLocale('de')
        await new Promise((resolve) => setTimeout(resolve, 5))
        seen.push(`a:${app.getLocale()}`)
      }),
      RequestContext.run(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        seen.push(`b:${app.getLocale()}`)
      }),
    ])
    expect(seen.sort()).toEqual(['a:de', 'b:en'])
    expect(app.getLocale()).toBe('en')
  })

  it('refuses names that are not language tags, since locales become file paths', () => {
    const app = make()
    for (const bad of ['../etc', 'en/../../x', '', 'e', 'en us', 'de\0']) {
      expect(() => app.setLocale(bad)).toThrow(InvalidLocaleException)
    }
    expect(() => app.setFallbackLocale('..')).toThrow(InvalidLocaleException)
    expect(make({ app: { locale: '../x' } }).getLocale()).toBe('en')
  })
})

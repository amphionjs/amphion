import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Encrypter,
  EncryptionServiceProvider,
  generateKey,
  MessageVerifier,
  MissingAppKeyException,
} from '../src/index.ts'

function makeApp(app: Record<string, unknown>): Application {
  return Application.configure({ basePath: import.meta.dirname })
    .withProviders([EncryptionServiceProvider])
    .withConfig({ app })
    .create()
}

afterEach(() => {
  Container.setInstance(undefined)
})

describe('EncryptionServiceProvider', () => {
  it('binds the encrypter and the verifier as singletons keyed from config', async () => {
    const key = generateKey()
    const app = makeApp({ key })
    await app.boot()
    const encrypter = app.make(Encrypter)
    expect(app.make(Encrypter)).toBe(encrypter)
    expect(new Encrypter({ key }).decrypt(encrypter.encrypt('x'))).toBe('x')
    expect(new MessageVerifier({ key }).unsign(app.make(MessageVerifier).sign('y'))).toBe('y')
  })

  it('boots without a key and fails only when the encrypter is resolved', async () => {
    const app = makeApp({})
    await app.boot()
    expect(() => app.make(Encrypter)).toThrow(MissingAppKeyException)
  })

  it.each([
    ['a comma-separated string', (keys: string[]) => ` ${keys.join(' , ')} `],
    ['a list', (keys: string[]) => keys],
  ])('reads previous keys from %s', async (_label, format) => {
    const oldKeys = [generateKey(), generateKey()]
    const app = makeApp({ key: generateKey(), previousKeys: format(oldKeys) })
    await app.boot()
    const encrypter = app.make(Encrypter)
    for (const oldKey of oldKeys) {
      expect(encrypter.decrypt(new Encrypter({ key: oldKey }).encrypt('old'))).toBe('old')
    }
  })
})

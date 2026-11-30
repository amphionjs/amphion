import { type ConfigPath, ServiceProvider } from '@amphion/core'
import { Encrypter } from './encrypter.ts'
import type { KeyInput, KeyRingOptions } from './key.ts'
import { MessageVerifier } from './message-verifier.ts'

/**
 * Binds the {@link Encrypter} and the {@link MessageVerifier} as singletons, keyed from the
 * `app.key` and `app.previousKeys` config values (`APP_KEY` and `APP_PREVIOUS_KEYS`).
 *
 * The key is checked when one of them is first resolved, not at registration, so commands that
 * do not need a key (such as `key:generate`) still boot without one. The HTTP layer resolves the
 * encrypter while booting, so a server with a missing or bad key fails before it listens.
 */
export class EncryptionServiceProvider extends ServiceProvider {
  register(): void {
    this.app.singleton(Encrypter, () => new Encrypter(this.#keys()))
    this.app.singleton(MessageVerifier, () => new MessageVerifier(this.#keys()))
  }

  #keys(): KeyRingOptions {
    const config = this.app.config
    return {
      key: config.get('app.key' as ConfigPath) as KeyInput | undefined,
      previousKeys: toList(config.get('app.previousKeys' as ConfigPath)),
    }
  }
}

/** Accepts a list or a comma-separated string, as `APP_PREVIOUS_KEYS` is. */
function toList(value: unknown): KeyInput[] {
  if (value === undefined || value === null || value === '') return []
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((key) => key.trim())
      .filter(Boolean)
  }
  if (Array.isArray(value)) return value as KeyInput[]
  return [value as KeyInput]
}

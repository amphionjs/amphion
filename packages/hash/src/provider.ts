import { type ConfigPath, ServiceProvider, type Token } from '@amphion/core'
import type { HashingConfig } from './config.ts'
import { HashManager } from './manager.ts'

/**
 * The hash manager's container alias, a `Symbol.for` key, so packages that must not depend on
 * `@amphion/hash` (the ORM's `hashed` cast) can find it.
 */
export const HASH_MANAGER_KEY: Token<HashManager> = Symbol.for(
  'amphion.hash.manager',
) as Token<HashManager>

/** Binds the {@link HashManager} behind the `Hash` facade, from `config/hashing.ts`. */
export class HashServiceProvider extends ServiceProvider {
  register(): void {
    const app = this.app
    app.singleton(HashManager, () => {
      const config = app.config.get('hashing' as ConfigPath) as HashingConfig | undefined
      return new HashManager(config ?? {})
    })
    app.alias(HASH_MANAGER_KEY, HashManager)
  }
}

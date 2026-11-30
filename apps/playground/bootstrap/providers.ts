// Service providers, in the order they register and boot.
import type { ProviderEntry } from '@amphion/core'
import { EncryptionServiceProvider } from '@amphion/encryption'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [EncryptionServiceProvider, AppServiceProvider] satisfies ProviderEntry[]

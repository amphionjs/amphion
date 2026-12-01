// Service providers, in the order they register and boot.
import type { ProviderEntry } from '@amphion/core'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HttpServiceProvider } from '@amphion/http'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HttpServiceProvider,
  AppServiceProvider,
] satisfies ProviderEntry[]

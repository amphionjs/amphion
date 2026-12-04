// Service providers, in the order they register and boot.
import type { ProviderEntry } from '@amphion/core'
import { DatabaseServiceProvider } from '@amphion/database'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HttpServiceProvider } from '@amphion/http'
import { OrmServiceProvider } from '@amphion/orm'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HttpServiceProvider,
  DatabaseServiceProvider,
  OrmServiceProvider,
  AppServiceProvider,
] satisfies ProviderEntry[]

// Service providers, in the order they register and boot.
import type { ProviderEntry } from '@amphion/core'
import { DatabaseServiceProvider } from '@amphion/database'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HashServiceProvider } from '@amphion/hash'
import { HttpServiceProvider } from '@amphion/http'
import { OrmServiceProvider } from '@amphion/orm'
import { SessionServiceProvider } from '@amphion/session'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HashServiceProvider,
  HttpServiceProvider,
  DatabaseServiceProvider,
  OrmServiceProvider,
  SessionServiceProvider,
  AppServiceProvider,
] satisfies ProviderEntry[]

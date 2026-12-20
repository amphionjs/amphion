// Service providers, in the order they register and boot.
import { AuthServiceProvider } from '@amphion/auth'
import { AuthorizationServiceProvider } from '@amphion/authorization'
import type { ProviderEntry } from '@amphion/core'
import { DatabaseServiceProvider } from '@amphion/database'
import { EncryptionServiceProvider } from '@amphion/encryption'
import { HashServiceProvider } from '@amphion/hash'
import { HttpServiceProvider } from '@amphion/http'
import { InertiaServiceProvider } from '@amphion/inertia'
import { OrmServiceProvider } from '@amphion/orm'
import { SessionServiceProvider } from '@amphion/session'
import { SocialiteServiceProvider } from '@amphion/socialite'
import { TranslationServiceProvider } from '@amphion/translation'
import { ViteServiceProvider } from '@amphion/vite'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  EncryptionServiceProvider,
  HashServiceProvider,
  HttpServiceProvider,
  DatabaseServiceProvider,
  OrmServiceProvider,
  SessionServiceProvider,
  AuthServiceProvider,
  AuthorizationServiceProvider,
  SocialiteServiceProvider,
  TranslationServiceProvider,
  ViteServiceProvider,
  InertiaServiceProvider,
  AppServiceProvider,
] satisfies ProviderEntry[]

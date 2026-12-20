import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  name: env.get('APP_NAME'),
  env: env.get('APP_ENV'),
  /** Show error details (the development error page). Ignored in production. */
  debug: env.get('APP_DEBUG'),
  /** The root of URLs made outside a request, such as signed links in emails. */
  url: env.get('APP_URL'),
  port: env.get('PORT'),
  /** The language of pages and messages (lang/<locale>/), and the one used when one is missing. */
  locale: 'en',
  fallbackLocale: 'en',
  /** The languages the playground offers; SetLocale picks one per visitor. */
  locales: ['en', 'de'],
  /** Encrypts cookies and signs values. Generate one with node lyre.ts key:generate. */
  key: env.get('APP_KEY'),
  /** Keys used before a rotation, comma-separated, so old values still decrypt. */
  previousKeys: (env.get('APP_PREVIOUS_KEYS') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean),
})

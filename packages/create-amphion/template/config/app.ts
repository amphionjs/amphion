import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  name: env.get('APP_NAME'),
  env: env.get('APP_ENV'),
  /** Show error details. Ignored in production. */
  debug: env.get('APP_DEBUG'),
  /** The root of URLs made outside a request, such as links in emails. */
  url: env.get('APP_URL'),
  port: env.get('PORT'),
  /** The language of messages (lang/<locale>/; `node lyre.ts lang:publish` copies the English ones). */
  locale: 'en',
  fallbackLocale: 'en',
  /** Encrypts cookies and signs values. Create one with node lyre.ts key:generate. */
  key: env.get('APP_KEY'),
  /** Keys used before a rotation, comma-separated, so old values still decrypt. */
  previousKeys: (env.get('APP_PREVIOUS_KEYS') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean),
})

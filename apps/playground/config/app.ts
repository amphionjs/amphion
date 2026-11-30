import { defineConfig } from '@amphion/core'
import env from '#bootstrap/env.ts'

export default defineConfig({
  name: env.get('APP_NAME'),
  env: env.get('APP_ENV'),
  port: env.get('PORT'),
  /** Encrypts cookies and signs values. Generate one with the command in .env.example. */
  key: env.get('APP_KEY'),
  /** Keys used before a rotation, comma-separated, so old values still decrypt. */
  previousKeys: (env.get('APP_PREVIOUS_KEYS') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean),
})

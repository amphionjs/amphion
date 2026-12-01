import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import type { ConfigPath } from '@amphion/core'
import { generateKey } from '@amphion/encryption'
import { Command } from '../command.ts'

/**
 * Sets APP_KEY in .env to a new random key (`base64:` + 32 bytes), like Laravel's
 * `key:generate`. It creates .env from .env.example when there is none, and never prints the
 * key unless asked with --show.
 */
export default class KeyGenerateCommand extends Command {
  static signature = `key:generate
    {--show : Display the key instead of writing it to .env}
    {--force : Replace an existing key, or write one in production, without asking}`
  static description = 'Set the application key'

  async handle(): Promise<number> {
    const key = generateKey()
    if (this.option('show')) {
      if (this.wantsJson()) this.json({ key })
      else this.line(key)
      return 0
    }

    const envPath = this.app.makePath('.env')
    const examplePath = this.app.makePath('.env.example')
    const exists = existsSync(envPath)
    const source = exists
      ? readFileSync(envPath, 'utf8')
      : existsSync(examplePath)
        ? readFileSync(examplePath, 'utf8')
        : ''
    const hasKey = (parseEnv(source).APP_KEY ?? '') !== ''
    const force = this.option('force') === true

    if (!force && (hasKey || this.app.isProduction())) {
      const question = hasKey
        ? 'APP_KEY is already set. Replace it? Encrypted cookies and signed URLs made with the old key stop working.'
        : 'The application is in production. Set a new key?'
      if (!(await this.confirm(question, false))) {
        if (this.wantsJson()) this.json({ updated: false, file: '.env' })
        else this.comment('Nothing changed. Pass --force to replace the key without asking.')
        return 0
      }
    }

    const line = `APP_KEY=${key}`
    const updated = /^[ \t]*(export[ \t]+)?APP_KEY[ \t]*=.*$/m.test(source)
      ? source.replace(/^[ \t]*(export[ \t]+)?APP_KEY[ \t]*=.*$/m, line)
      : `${source}${source === '' || source.endsWith('\n') ? '' : '\n'}${line}\n`
    // .env holds secrets: readable by its owner only.
    writeFileSync(envPath, updated, { mode: 0o600 })
    if (!exists) chmodSync(envPath, 0o600)
    this.app.config.set('app.key' as ConfigPath, key as never)

    if (this.wantsJson()) {
      this.json({ updated: true, file: '.env', created: !exists })
      return 0
    }
    if (!exists)
      this.info(existsSync(examplePath) ? 'Created .env from .env.example.' : 'Created .env.')
    this.info('Application key set successfully.')
    if (hasKey) {
      this.comment(
        'To keep values made with the old key readable, add the old key to APP_PREVIOUS_KEYS.',
      )
    }
    if (process.env.APP_KEY) {
      this.warn('APP_KEY is also set in the environment, which takes precedence over .env.')
    }
    return 0
  }
}

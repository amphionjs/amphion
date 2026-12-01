import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { type ConfigPath, Exception } from '@amphion/core'
import { parseKey } from '@amphion/encryption'
import { Command } from '../command.ts'

/**
 * Checks the environment without printing a single value: the app booted (so bootstrap/env.ts
 * validated every variable), .env exists, every variable in .env.example is set, and APP_KEY is
 * a valid key. Exits with 1 when something needs fixing.
 */
export default class EnvCheckCommand extends Command {
  static signature = 'env:check'
  static description = 'Check that the environment is complete and valid (never prints values)'

  handle(): number {
    const envPath = this.app.makePath('.env')
    const examplePath = this.app.makePath('.env.example')
    const envFile = existsSync(envPath)
    const fileVars = envFile ? parseEnv(readFileSync(envPath, 'utf8')) : {}
    const exampleVars = existsSync(examplePath)
      ? Object.keys(parseEnv(readFileSync(examplePath, 'utf8')))
      : []
    const isSet = (name: string) => {
      const value = process.env[name] ?? fileVars[name]
      return value !== undefined
    }
    const missing = exampleVars.filter((name) => !isSet(name))

    let appKey: 'valid' | 'missing' | 'invalid' = 'valid'
    let appKeyProblem: string | null = null
    try {
      parseKey(this.app.config.get('app.key' as ConfigPath) as string | undefined)
    } catch (error) {
      appKey =
        error instanceof Exception && error.code === 'E_MISSING_APP_KEY' ? 'missing' : 'invalid'
      appKeyProblem = error instanceof Error ? error.message : String(error)
    }

    const ok = missing.length === 0 && appKey === 'valid'
    if (this.wantsJson()) {
      this.json({ ok, envFile, missing, appKey })
      return ok ? 0 : 1
    }

    this.newLine()
    this.output.twoColumn('bootstrap/env.ts validation', this.output.style('green', 'PASSED'))
    this.output.twoColumn('.env file', envFile ? 'found' : this.output.style('yellow', 'not found'))
    this.output.twoColumn(
      `Variables from .env.example (${exampleVars.length})`,
      missing.length === 0 ? 'all set' : this.output.style('red', `${missing.length} missing`),
    )
    for (const name of missing)
      this.output.twoColumn(`  ${name}`, this.output.style('red', 'missing'))
    this.output.twoColumn(
      'APP_KEY',
      appKey === 'valid' ? this.output.style('green', 'valid') : this.output.style('red', appKey),
    )
    this.newLine()
    if (appKeyProblem !== null) this.warn(`${appKeyProblem} Run node lyre.ts key:generate.`)
    if (ok) this.info('The environment looks good.')
    return ok ? 0 : 1
  }
}

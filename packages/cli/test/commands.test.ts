import { statSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { parseEnv } from 'node:util'
import { generateKey, parseKey } from '@amphion/encryption'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FakePrompter, Lyre, Output } from '../src/index.ts'
import { tempApp } from './helpers.ts'

const EXAMPLE = `APP_NAME=Demo
# A comment that must survive.
APP_KEY=
PORT=3000
`

let savedKey: string | undefined
beforeEach(() => {
  savedKey = process.env.APP_KEY
  delete process.env.APP_KEY
})
afterEach(() => {
  if (savedKey === undefined) delete process.env.APP_KEY
  else process.env.APP_KEY = savedKey
})

describe('key:generate', () => {
  it('creates .env from .env.example, readable by its owner only', async () => {
    const { app, read, dir } = tempApp({ '.env.example': EXAMPLE })
    const { exitCode, output } = await Lyre.call(app, 'key:generate')
    expect(exitCode).toBe(0)
    expect(output).toBe('Created .env from .env.example.\nApplication key set successfully.\n')
    const env = read('.env')
    expect(env).toContain('# A comment that must survive.')
    const key = parseEnv(env).APP_KEY
    expect(() => parseKey(key)).not.toThrow()
    expect(output).not.toContain(key)
    expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600)
    expect(app.config.get('app.key' as never)).toBe(key)
  })

  it('appends the key when .env has none', async () => {
    const { app, read } = tempApp({ '.env': 'APP_NAME=Demo' })
    await Lyre.call(app, 'key:generate')
    expect(read('.env')).toMatch(/^APP_NAME=Demo\nAPP_KEY=base64:[\w+/=]+\n$/)
  })

  it('keeps an existing key unless confirmed or forced', async () => {
    const old = generateKey()
    const { app, read } = tempApp({ '.env': `APP_KEY=${old}\n` })

    const kept = await Lyre.call(app, 'key:generate')
    expect(kept.exitCode).toBe(0)
    expect(kept.output).toContain('Nothing changed.')
    expect(read('.env')).toBe(`APP_KEY=${old}\n`)

    const prompter = new FakePrompter({
      'APP_KEY is already set. Replace it? Encrypted cookies and signed URLs made with the old key stop working.': true,
    })
    const replaced = await Lyre.call(app, 'key:generate', { prompter })
    expect(replaced.output).toContain('add the old key to APP_PREVIOUS_KEYS')
    expect(read('.env')).not.toContain(old)

    const current = read('.env')
    await Lyre.call(app, 'key:generate --force')
    expect(read('.env')).not.toBe(current)
  })

  it('asks before writing a key in production', async () => {
    const { app } = tempApp({ '.env': 'APP_KEY=\n' }, { environment: 'production' })
    const prompter = new FakePrompter({ 'The application is in production. Set a new key?': false })
    const { output } = await Lyre.call(app, 'key:generate', { prompter })
    expect(prompter.asked).toHaveLength(1)
    expect(output).toContain('Nothing changed.')
  })

  it('prints a key without writing it with --show', async () => {
    const { app, dir } = tempApp()
    const { output } = await Lyre.call(app, 'key:generate --show')
    expect(() => parseKey(output.trim())).not.toThrow()
    expect(() => statSync(join(dir, '.env'))).toThrow()
  })

  it('warns when the real environment overrides .env', async () => {
    process.env.APP_KEY = generateKey()
    const { app } = tempApp({ '.env': '' })
    const { errorOutput } = await Lyre.call(app, 'key:generate')
    expect(errorOutput).toContain('APP_KEY is also set in the environment')
  })
})

describe('env:check', () => {
  it('passes with a complete .env and a valid key', async () => {
    const key = generateKey()
    const { app } = tempApp(
      { '.env.example': 'APP_KEY=\nPORT=3000\n', '.env': `APP_KEY=${key}\nPORT=4000\n` },
      { config: { app: { key } } },
    )
    const { exitCode, output } = await Lyre.call(app, 'env:check --json')
    expect(exitCode).toBe(0)
    expect(JSON.parse(output)).toEqual({ ok: true, envFile: true, missing: [], appKey: 'valid' })
  })

  it('lists missing variables and a bad key, never values', async () => {
    const { app } = tempApp(
      { '.env.example': 'APP_KEY=\nSECRET_TOKEN=\n', '.env': 'APP_KEY=base64:nope\n' },
      { config: { app: { key: 'base64:nope' } } },
    )
    const { exitCode, output, errorOutput } = await Lyre.call(app, 'env:check')
    expect(exitCode).toBe(1)
    expect(output).toContain('SECRET_TOKEN')
    expect(output).toContain('invalid')
    expect(output + errorOutput).not.toContain('nope')
  })
})

describe('about', () => {
  it('describes the app as JSON', async () => {
    const { app } = tempApp({}, { config: { app: { name: 'Demo', debug: true } } })
    const { output } = await Lyre.call(app, 'about --json')
    const info = JSON.parse(output)
    expect(info.environment).toMatchObject({
      applicationName: 'Demo',
      nodeVersion: process.versions.node,
      environment: 'testing',
      debugMode: true,
    })
  })

  it('prints dotted rows', async () => {
    const { app } = tempApp({}, { config: { app: { name: 'Demo' } } })
    const { output } = await Lyre.call(app, 'about')
    expect(output).toMatch(/ {2}Application Name \.+ Demo\n/)
  })
})

describe('tinker', () => {
  it('evaluates TypeScript with top-level await in the booted app', async () => {
    const { app } = tempApp({}, { config: { app: { name: 'Demo' } } })
    const { exitCode, output } = await Lyre.call(app, 'tinker', {
      input:
        "const n: number = 40 + 2\nawait Promise.resolve(n)\nconfig('app.name')\nStr.slug('Hi There')\n.exit\n",
    })
    expect(exitCode).toBe(0)
    expect(output).toContain('42')
    expect(output).toContain("'Demo'")
    expect(output).toContain("'hi-there'")
    expect(app.state).toBe('ready')
  })
})

describe('Output', () => {
  function output(options: { json?: boolean; quiet?: boolean } = {}) {
    const collect = () => {
      const stream = new PassThrough()
      let text = ''
      stream.on('data', (chunk: Buffer) => {
        text += chunk.toString()
      })
      return { stream, text: () => text }
    }
    const stdout = collect()
    const stderr = collect()
    const out = new Output({
      stdout: stdout.stream,
      stderr: stderr.stream,
      columns: 30,
      ...options,
    })
    return { out, stdout: stdout.text, stderr: stderr.text }
  }

  it('draws tables without colour when not in a terminal', () => {
    const { out, stdout } = output()
    out.table(
      ['Name', 'Age'],
      [
        ['Ann', 31],
        ['Bob', null],
      ],
    )
    expect(stdout()).toBe(
      '+------+-----+\n| Name | Age |\n+------+-----+\n| Ann  | 31  |\n| Bob  |     |\n+------+-----+\n',
    )
  })

  it('pads two columns with dots to the width', () => {
    const { out, stdout } = output()
    out.twoColumn('Left', 'Right')
    expect(stdout()).toBe('  Left ................. Right\n')
  })

  it('moves messages to stderr in JSON mode and keeps JSON on stdout', () => {
    const { out, stdout, stderr } = output({ json: true })
    out.info('working')
    out.writeJson({ ok: true })
    expect(stdout()).toBe('{\n  "ok": true\n}\n')
    expect(stderr()).toBe('working\n')
  })

  it('prints only errors and JSON when quiet', () => {
    const { out, stdout, stderr } = output({ quiet: true })
    out.info('hidden')
    out.warn('hidden too')
    out.error('shown')
    expect(stdout()).toBe('')
    expect(stderr()).toBe('shown\n')
  })

  it('prints a progress bar once outside a terminal', () => {
    const { out, stdout } = output()
    const bar = out.progress(4)
    bar.advance()
    bar.advance(2)
    expect(bar.current).toBe(3)
    bar.finish()
    expect(stdout()).toBe(` 4/4 [${'▓'.repeat(28)}] 100%\n`)
  })
})

import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { REPLEval } from 'node:repl'
import { pathToFileURL } from 'node:url'
import { Arr, collect, config, resolve, Str } from '@amphion/core'
import { Command } from '../command.ts'

/**
 * A REPL with the app booted, like Laravel's Tinker. `app`, `config`, `resolve`, `Str`, `Arr`,
 * `collect`, `route` and `url` (when @amphion/http is installed) and every model in app/Models
 * are in scope. Top-level `await` works, and TypeScript type annotations are stripped.
 */
export default class TinkerCommand extends Command {
  static signature = 'tinker'
  static description = 'Interact with your application in a REPL'
  static startApp = true

  async handle(): Promise<void> {
    const repl = await import('node:repl')
    const { stripTypeScriptTypes } = await import('node:module')
    quietly(() => stripTypeScriptTypes(''))
    const context: Record<string, unknown> = {
      app: this.app,
      config,
      resolve,
      Str,
      Arr,
      collect,
      ...(await this.#httpHelpers()),
      ...(await this.#models()),
    }

    this.info(`Amphion Tinker (Node ${process.versions.node}). Type .exit or press Ctrl+D to quit.`)
    this.comment(`In scope: ${Object.keys(context).join(', ')}`)

    const input = this.stdin
    const server = repl.start({
      prompt: '> ',
      input,
      output: this.output.stdout,
      terminal: (input as { isTTY?: boolean }).isTTY === true,
      useGlobal: false,
    })
    Object.assign(server.context, context)

    // Strip TypeScript annotations, then let Node's eval run it (with top-level await).
    const evaluate: REPLEval = server.eval
    ;(server as { eval: REPLEval }).eval = function (this: unknown, code, ctx, file, callback) {
      let js = code
      try {
        js = stripTypeScriptTypes(code)
      } catch {
        // Incomplete or invalid input: let the default eval report it or wait for more lines.
      }
      evaluate.call(this as never, js, ctx, file, callback)
    } as REPLEval

    const historyDir = this.app.storagePath('framework')
    if (server.terminal) {
      mkdirSync(historyDir, { recursive: true })
      server.setupHistory(join(historyDir, '.tinker_history'), () => {})
    }
    await new Promise<void>((done) => server.on('exit', () => done()))
  }

  /** `route` and `url`, imported the way the app resolves @amphion/http. */
  async #httpHelpers(): Promise<Record<string, unknown>> {
    try {
      const require = createRequire(this.app.makePath('package.json'))
      const http = (await import(pathToFileURL(require.resolve('@amphion/http')).href)) as Record<
        string,
        unknown
      >
      return { route: http.route, url: http.url }
    } catch {
      return {}
    }
  }

  /** The default exports of app/Models/*, by file name. */
  async #models(): Promise<Record<string, unknown>> {
    const dir = this.app.appPath('Models')
    if (!existsSync(dir)) return {}
    const models: Record<string, unknown> = {}
    for (const file of readdirSync(dir)) {
      if (!/\.(ts|js)$/.test(file) || file.endsWith('.d.ts')) continue
      const module = (await import(pathToFileURL(join(dir, file)).href)) as { default?: unknown }
      if (module.default !== undefined) models[file.replace(/\.(ts|js)$/, '')] = module.default
    }
    return models
  }
}

/**
 * Runs `fn` without its ExperimentalWarning: Node warns once, on the first call of
 * `stripTypeScriptTypes`, which would otherwise interrupt the first line typed in the REPL.
 */
function quietly(fn: () => unknown): void {
  const emit = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning.message
    if (text.includes('stripTypeScriptTypes')) return
    ;(emit as (...args: unknown[]) => void).call(process, warning, ...rest)
  }) as typeof process.emitWarning
  try {
    fn()
  } finally {
    process.emitWarning = emit
  }
}

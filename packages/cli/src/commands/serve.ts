import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Command } from '../command.ts'

/**
 * Runs `server.ts` in a child process with Node's built-in `--watch`, so the server restarts when
 * a file changes. Flags such as `--conditions` given to `node lyre.ts` are passed on. Before it
 * starts, it regenerates the route types (`route:types`) when the HTTP package provides them.
 *
 * When the app has a `vite.config.ts`, it starts Vite's dev server beside it (Laravel runs
 * `npm run dev` in a second terminal), and stops both together.
 */
export default class ServeCommand extends Command {
  static signature = `serve
    {--port= : The port to listen on (sets PORT for the server)}
    {--no-reload : Do not restart the server when files change}
    {--no-vite : Do not start the Vite dev server}`
  static description = 'Serve the application on the development server'

  async handle(): Promise<number> {
    const entry = ['server.ts', 'server.js'].find((file) => existsSync(this.app.makePath(file)))
    if (entry === undefined) this.fail('server.ts was not found in the application root.')

    if ((await this.kernel.commands()).has('route:types')) {
      await this.callSilently('route:types')
    }

    const port = this.option<string | null>('port')
    if (port !== null && !/^\d+$/.test(port)) this.fail(`The port "${port}" is not a number.`)
    const watch = this.option('no-reload') !== true
    const args = [
      ...process.execArgv.filter((arg) => !arg.startsWith('--watch')),
      ...(watch ? ['--watch'] : []),
      entry,
    ]
    this.info(
      watch
        ? 'Starting the development server. It restarts when a file changes. Press Ctrl+C to stop.'
        : 'Starting the server. Press Ctrl+C to stop.',
    )

    const vite = this.option('no-vite') === true ? undefined : this.#startVite()
    const child = spawn(process.execPath, args, {
      cwd: this.app.basePath,
      stdio: 'inherit',
      env: port === null ? process.env : { ...process.env, PORT: port },
    })
    // Ctrl+C reaches the child through the terminal; wait for it to shut down cleanly.
    const ignore = () => {}
    const forward = (signal: NodeJS.Signals) => child.kill(signal)
    process.on('SIGINT', ignore)
    process.on('SIGTERM', forward)
    try {
      return await new Promise<number>((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', (code) => resolve(code ?? 0))
      })
    } finally {
      process.off('SIGINT', ignore)
      process.off('SIGTERM', forward)
      if (vite !== undefined && vite.exitCode === null) vite.kill('SIGTERM')
    }
  }

  /** Starts `vite` from the app's dependencies when it has a Vite config. */
  #startVite(): ChildProcess | undefined {
    const config = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs'].find((file) =>
      existsSync(this.app.makePath(file)),
    )
    if (config === undefined) return undefined
    let bin: string
    try {
      const manifest = createRequire(this.app.makePath('package.json')).resolve('vite/package.json')
      bin = join(dirname(manifest), 'bin', 'vite.js')
    } catch {
      this.warn(`${config} found, but vite is not installed: run your package manager's install.`)
      return undefined
    }
    // Node loads the config (`--configLoader native`, as Node runs the app's TypeScript), so
    // --conditions and other flags reach its imports too. Vite's default loader bundles the
    // config instead, and with it linked packages from their dist/, whatever the conditions say.
    const flags = process.execArgv.filter((arg) => !arg.startsWith('--watch'))
    const child = spawn(process.execPath, [...flags, bin, '--configLoader', 'native'], {
      cwd: this.app.basePath,
      stdio: 'inherit',
      env: process.env,
    })
    child.on('error', (error) => this.warn(`Vite did not start: ${error.message}`))
    return child
  }
}

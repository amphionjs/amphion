import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { Command } from '../command.ts'

/**
 * Runs `server.ts` in a child process with Node's built-in `--watch`, so the server restarts when
 * a file changes. Flags such as `--conditions` given to `node lyre.ts` are passed on. Before it
 * starts, it regenerates the route types (`route:types`) when the HTTP package provides them.
 */
export default class ServeCommand extends Command {
  static signature = `serve
    {--port= : The port to listen on (sets PORT for the server)}
    {--no-reload : Do not restart the server when files change}`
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
    }
  }
}

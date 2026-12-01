import { existsSync, readFileSync } from 'node:fs'
import type { ConfigPath } from '@amphion/core'
import { Command } from '../command.ts'
import { frameworkVersion } from '../support.ts'

/** Basic information about the app, like Laravel's `about`. */
export default class AboutCommand extends Command {
  static signature = 'about'
  static description = 'Display basic information about your application'

  handle(): void {
    const app = this.app
    const config = app.config
    const debug = config.get('app.debug' as ConfigPath) as unknown
    const url = config.get('app.url' as ConfigPath) as unknown
    const name = config.get('app.name' as ConfigPath) as unknown
    const info = {
      environment: {
        applicationName: typeof name === 'string' ? name : null,
        amphionVersion: frameworkVersion(),
        nodeVersion: process.versions.node,
        environment: app.environment,
        debugMode: debug === true,
        url: typeof url === 'string' ? url : null,
        basePath: app.basePath.replace(/[\\/]+$/, ''),
      },
      packages: amphionPackages(app.makePath('package.json')),
      providers: app.providers.map((provider) => provider.constructor.name),
    }

    if (this.wantsJson()) {
      this.json(info)
      return
    }
    const env = info.environment
    this.newLine()
    this.line(`  ${this.output.style(['green', 'bold'], 'Environment')}`)
    this.output.twoColumn('Application Name', env.applicationName ?? '')
    this.output.twoColumn('Amphion Version', env.amphionVersion)
    this.output.twoColumn('Node Version', env.nodeVersion)
    this.output.twoColumn('Environment', env.environment)
    this.output.twoColumn(
      'Debug Mode',
      env.debugMode ? this.output.style('yellow', 'ENABLED') : 'OFF',
    )
    this.output.twoColumn('URL', env.url ?? '')
    this.output.twoColumn('Base Path', env.basePath)
    if (info.packages.length > 0) {
      this.newLine()
      this.line(`  ${this.output.style(['green', 'bold'], 'Packages')}`)
      for (const pkg of info.packages) this.output.twoColumn(pkg.name, pkg.version)
    }
    this.newLine()
    this.line(`  ${this.output.style(['green', 'bold'], 'Providers')}`)
    for (const provider of info.providers) this.line(`  ${provider}`)
    this.newLine()
  }
}

/** The @amphion/* packages the app depends on, with the version range it asks for. */
function amphionPackages(path: string): { name: string; version: string }[] {
  if (!existsSync(path)) return []
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  return Object.entries(manifest.dependencies ?? {})
    .filter(([name]) => name.startsWith('@amphion/'))
    .map(([name, version]) => ({ name, version }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

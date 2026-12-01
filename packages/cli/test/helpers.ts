import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Application, Container } from '@amphion/core'
import { afterEach } from 'vitest'

const dirs: string[] = []
const apps: Application[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

export const PROVIDERS = `// Service providers, in the order they register and boot.
import type { ProviderEntry } from '@amphion/core'
import { HttpServiceProvider } from '@amphion/http'
import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'

export default [
  HttpServiceProvider,
  AppServiceProvider,
] satisfies ProviderEntry[]
`

export const CONFIG_TYPES = `// Types \`config('app.name')\` and friends. Add one line per file in config/.
import type app from '#config/app.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
  }
}
`

/** A throwaway app folder with the given files, and an Application for it (not booted). */
export function tempApp(
  files: Record<string, string> = {},
  options: { environment?: string; config?: Record<string, unknown> } = {},
): { app: Application; dir: string; read(path: string): string } {
  const dir = mkdtempSync(join(tmpdir(), 'amphion-cli-'))
  dirs.push(dir)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  const builder = Application.configure({ basePath: dir }).withConfig(options.config ?? {})
  if (options.environment) builder.withEnvironment(options.environment)
  const app = builder.create()
  apps.push(app)
  return { app, dir, read: (path) => readFileSync(join(dir, path), 'utf8') }
}

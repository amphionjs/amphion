import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { CommandEntry } from '@amphion/cli'
import { ServiceProvider, Str } from '@amphion/core'
import { Model, type ModelClass, modelMeta } from './model.ts'

/** The router's container alias (`ROUTER_KEY` in @amphion/http). */
const ROUTER_KEY = Symbol.for('amphion.http.router')

interface RouterWithImplicitBinding {
  implicitBinding?(resolver: (parameter: string) => ModelClass | undefined): void
}

/** Every model file under a folder, recursively. */
function modelFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...modelFiles(path))
    else if (/\.(ts|js|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(path)
  }
  return files
}

/**
 * Registers the ORM: loads the models in `app/Models` at boot (so polymorphic relations can find
 * them by name), sets up implicit route model binding (`{post}` → `Post`) when @amphion/http
 * is installed, and adds the `make:model` and `make:factory` commands.
 */
export class OrmServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [
    () => import('./commands/make-model.ts'),
    () => import('./commands/make-factory.ts'),
  ]

  /** The models found in app/Models, by class name. */
  readonly models: Map<string, ModelClass> = new Map()

  async boot(): Promise<void> {
    for (const file of modelFiles(this.app.appPath('Models'))) {
      const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
      const Class = module.default
      if (typeof Class === 'function' && Class.prototype instanceof Model) {
        const model = Class as ModelClass
        modelMeta(model)
        this.models.set(model.name, model)
      }
    }
    if (this.app.bound(ROUTER_KEY)) {
      const router = this.app.make(ROUTER_KEY) as RouterWithImplicitBinding
      router.implicitBinding?.((parameter) => this.models.get(Str.studly(parameter)))
    }
  }
}

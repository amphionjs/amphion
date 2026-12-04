import { performance } from 'node:perf_hooks'
import type { Application } from '@amphion/core'

/** A seeder class. */
export type SeederClass = new (...args: never[]) => Seeder

/** Reports each seeder as it runs (`db:seed` prints them). */
export type SeederReporter = (name: string, state: 'running' | 'done', time?: number) => void

interface SeederContext {
  app: Application | undefined
  report: SeederReporter | undefined
}

let bind: (seeder: Seeder, context: SeederContext) => void

/**
 * Base class of seeders, like Laravel's:
 *
 * ```ts
 * // database/seeders/DatabaseSeeder.ts
 * import { Seeder } from '@amphion/database'
 * import UserSeeder from './UserSeeder.ts'
 *
 * export default class DatabaseSeeder extends Seeder {
 *   async run() {
 *     await this.call([UserSeeder])
 *   }
 * }
 * ```
 *
 * `node lyre.ts db:seed` runs `DatabaseSeeder`; `--class=UserSeeder` runs another. Seeders are
 * built through the container, so `static inject` works, and `run()` is called with
 * `static methods` support.
 */
export abstract class Seeder {
  #context: SeederContext = { app: undefined, report: undefined }

  static {
    bind = (seeder, context) => {
      seeder.#context = context
    }
  }

  /** Seeds the database. */
  abstract run(...args: never[]): void | Promise<void>

  /** Runs other seeders, in order. */
  async call(seeders: SeederClass | readonly SeederClass[]): Promise<void> {
    const list = Array.isArray(seeders) ? seeders : [seeders as SeederClass]
    for (const Class of list) {
      await runSeeder(Class, this.#context.app, this.#context.report)
    }
  }

  /** Runs other seeders without reporting them. */
  async callSilent(seeders: SeederClass | readonly SeederClass[]): Promise<void> {
    const list = Array.isArray(seeders) ? seeders : [seeders as SeederClass]
    for (const Class of list) await runSeeder(Class, this.#context.app, undefined)
  }
}

/** Builds a seeder (through the container when there is an app) and runs it. */
export async function runSeeder(
  Class: SeederClass,
  app: Application | undefined,
  report?: SeederReporter,
): Promise<void> {
  const seeder = app ? await app.makeAsync(Class) : new (Class as new () => Seeder)()
  bind(seeder, { app, report })
  report?.(Class.name, 'running')
  const started = performance.now()
  if (app) await app.call(seeder, 'run')
  else await (seeder.run as () => unknown)()
  report?.(Class.name, 'done', Math.round((performance.now() - started) * 100) / 100)
}

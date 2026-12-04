import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { Command } from '../command.ts'
import { STUBS } from '../stubs.ts'

/** Copies the generator stubs to stubs/, where they take precedence over the built-in ones. */
export default class StubPublishCommand extends Command {
  static signature = `stub:publish
    {--force : Overwrite stubs that were already published}`
  static description = 'Publish the stubs the make:* generators use, so you can change them'

  async handle(): Promise<void> {
    const dir = this.app.makePath('stubs')
    mkdirSync(dir, { recursive: true })
    const created: string[] = []
    // The built-in stubs, plus those of generators that packages add (their static `stubs`).
    const stubs: Record<string, string> = { ...STUBS }
    for (const command of (await this.kernel.commands()).values()) {
      Object.assign(stubs, (command as { stubs?: Record<string, string> }).stubs)
    }
    for (const [name, content] of Object.entries(stubs)) {
      const path = this.app.makePath('stubs', `${name}.stub`)
      if (existsSync(path) && this.option('force') !== true) continue
      writeFileSync(path, content)
      created.push(`stubs/${name}.stub`)
    }
    if (this.wantsJson()) this.json({ created })
    else if (created.length === 0)
      this.comment('The stubs are already published. Use --force to overwrite them.')
    else this.info(`Published ${created.length} stubs to stubs/.`)
  }
}

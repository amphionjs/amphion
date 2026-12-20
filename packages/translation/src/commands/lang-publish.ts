import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Command } from '@amphion/cli'
import { DEFAULT_LANG_PATH } from '../translator.ts'

/**
 * Copies Amphion's English messages (`validation`, `auth`, `passwords`, `pagination`) into the
 * app's `lang/en/`, like Laravel's `lang:publish`, so they can be changed or translated.
 */
export default class LangPublishCommand extends Command {
  static signature = `lang:publish
    {--existing : Publish and overwrite only the files that have already been published}
    {--force : Overwrite any existing files}`
  static description = 'Publish all language files that are available for customization'

  handle(): number {
    const published: string[] = []
    const skipped: string[] = []
    const force = this.option('force') === true
    const existing = this.option('existing') === true
    for (const locale of readdirSync(DEFAULT_LANG_PATH)) {
      const target = this.app.makePath('lang', locale)
      mkdirSync(target, { recursive: true })
      for (const file of readdirSync(join(DEFAULT_LANG_PATH, locale))) {
        const destination = join(target, file)
        const exists = existsSync(destination)
        if ((exists && !force && !existing) || (existing && !exists)) {
          skipped.push(`lang/${locale}/${file}`)
          continue
        }
        copyFileSync(join(DEFAULT_LANG_PATH, locale, file), destination)
        published.push(`lang/${locale}/${file}`)
      }
    }
    if (this.wantsJson()) {
      this.json({ published, skipped })
      return 0
    }
    for (const file of published) this.line(`  ${file}`)
    if (skipped.length > 0) {
      this.warn(`Skipped ${skipped.length} existing file(s). Use --force to overwrite them.`)
    }
    this.info('Language files published.')
    return 0
  }
}

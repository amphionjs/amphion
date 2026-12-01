import { Str } from '@amphion/core'
import { InvalidNameException } from '../errors.ts'
import { GeneratorCommand } from '../generator.ts'
import { addConfigType, configTypesFile } from '../insert.ts'

const RESERVED = new Set(['default', 'delete', 'export', 'import', 'new', 'class', 'function'])

/**
 * `make:config mail` writes config/mail.ts and adds `mail: typeof mail` to the ConfigRegistry
 * augmentation in types/config.ts, so `config('mail.from')` is typed at once.
 */
export default class MakeConfigCommand extends GeneratorCommand {
  static signature = `make:config
    {name : The config file name, such as mail (read as config('mail.*'))}
    {--force : Overwrite the config file if it already exists}`
  static description = 'Create a new config file and type it'

  handle(): void {
    const key = this.argument('name').trim().replace(/\.ts$/, '')
    if (!/^[a-z][a-z0-9_-]*$/i.test(key)) {
      throw new InvalidNameException(`"${key}" is not a valid config file name.`, {
        help: 'Use letters, digits, - and _, such as mail or feature-flags.',
      })
    }
    const camel = Str.camel(key)
    const identifier = RESERVED.has(camel) ? `${camel}Config` : camel
    this.writeFromStub(
      'config',
      `config/${key}.ts`,
      { key },
      { type: 'Config', force: this.option('force') === true },
    )
    this.updateFile('types/config.ts', (source) => addConfigType(source, key, identifier), {
      manual: `Add "${key}: typeof ${identifier}" to ConfigRegistry, importing it with: import type ${identifier} from '#config/${key}.ts'.`,
      create: () => configTypesFile(key, identifier),
    })
    this.report()
  }
}

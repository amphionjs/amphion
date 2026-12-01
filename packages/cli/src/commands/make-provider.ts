import { GeneratorCommand, parseClassName } from '../generator.ts'
import { addProvider } from '../insert.ts'

/**
 * `make:provider RiakServiceProvider` writes app/Providers/RiakServiceProvider.ts and adds it
 * to bootstrap/providers.ts.
 */
export default class MakeProviderCommand extends GeneratorCommand {
  static signature = `make:provider
    {name : The name of the service provider}
    {--force : Overwrite the provider if it already exists}`
  static description = 'Create a new service provider class and register it'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    this.writeFromStub(
      'provider',
      `app/Providers/${name.path}.ts`,
      { className: name.className },
      { type: 'Provider', force: this.option('force') === true },
    )
    const importPath = `#app/Providers/${name.path}.ts`
    this.updateFile(
      'bootstrap/providers.ts',
      (source) => addProvider(source, name.className, importPath),
      {
        manual: `Add it to the provider list yourself: import ${name.className} from '${importPath}'.`,
      },
    )
    this.report()
  }
}

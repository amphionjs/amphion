import { GeneratorCommand, parseClassName } from '@amphion/cli'
import { INERTIA_STUBS } from '../stubs.ts'

/** `make:inertia-middleware` writes app/Http/Middleware/HandleInertiaRequests.ts. */
export default class MakeInertiaMiddlewareCommand extends GeneratorCommand {
  static signature = `make:inertia-middleware
    {name=HandleInertiaRequests : The name of the middleware}
    {--force : Overwrite the middleware if it already exists}`
  static description = 'Create a new Inertia middleware'
  static stubs: Readonly<Record<string, string>> = INERTIA_STUBS

  handle(): void {
    const name = parseClassName(String(this.argument('name') ?? 'HandleInertiaRequests'))
    this.writeFromStub(
      'inertia-middleware',
      `app/Http/Middleware/${name.path}.ts`,
      { className: name.className },
      { type: 'Middleware', force: this.option('force') === true },
    )
    this.report()
  }
}

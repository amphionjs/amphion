import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:middleware EnsureTokenIsValid` writes app/Http/Middleware/EnsureTokenIsValid.ts. */
export default class MakeMiddlewareCommand extends GeneratorCommand {
  static signature = `make:middleware
    {name : The name of the middleware}
    {--force : Overwrite the middleware if it already exists}`
  static description = 'Create a new middleware class'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    this.writeFromStub(
      'middleware',
      `app/Http/Middleware/${name.path}.ts`,
      { className: name.className },
      { type: 'Middleware', force: this.option('force') === true },
    )
    this.report()
  }
}

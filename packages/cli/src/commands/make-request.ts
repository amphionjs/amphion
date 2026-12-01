import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:request StorePostRequest` writes a Form Request to app/Http/Requests. */
export default class MakeRequestCommand extends GeneratorCommand {
  static signature = `make:request
    {name : The name of the form request}
    {--force : Overwrite the request if it already exists}`
  static description = 'Create a new form request class'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    this.writeFromStub(
      'request',
      `app/Http/Requests/${name.path}.ts`,
      { className: name.className },
      { type: 'Request', force: this.option('force') === true },
    )
    this.report()
  }
}

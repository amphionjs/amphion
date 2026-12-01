import { Str } from '@amphion/core'
import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:controller Posts --resource` writes app/Http/Controllers/PostsController.ts. */
export default class MakeControllerCommand extends GeneratorCommand {
  static signature = `make:controller
    {name : The name of the controller ("Controller" is added when missing)}
    {--r|resource : Generate a resource controller (the seven resource actions)}
    {--api : Generate an API resource controller (no create and edit actions)}
    {--i|invokable : Generate a single-action controller with handle()}
    {--force : Overwrite the controller if it already exists}`
  static description = 'Create a new controller class'

  handle(): void {
    const name = parseClassName(this.argument('name'), 'Controller')
    const base = name.className.replace(/Controller$/, '') || name.className
    const resource = Str.kebab(Str.plural(base))
    const stub = this.option('invokable')
      ? 'controller.invokable'
      : this.option('api')
        ? 'controller.api'
        : this.option('resource')
          ? 'controller.resource'
          : 'controller'
    this.writeFromStub(
      stub,
      `app/Http/Controllers/${name.path}.ts`,
      {
        className: name.className,
        resource,
        parameter: Str.singular(resource).replace(/-/g, '_'),
      },
      { type: 'Controller', force: this.option('force') === true },
    )
    this.report()
  }
}

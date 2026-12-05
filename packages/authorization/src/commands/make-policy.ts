import { GeneratorCommand, parseClassName } from '@amphion/cli'
import { Str } from '@amphion/core'
import { AUTHORIZATION_STUBS } from '../stubs.ts'

/**
 * `make:policy PostPolicy --model=Post` writes app/Policies/PostPolicy.ts. With a model, it has
 * Laravel's resource methods (viewAny, view, create, update, delete, restore, forceDelete).
 * The gate finds it by name for the Post model.
 */
export default class MakePolicyCommand extends GeneratorCommand {
  static signature = `make:policy
    {name : The name of the policy ("Policy" is added when missing)}
    {--m|model= : The model the policy applies to}
    {--force : Overwrite the policy if it already exists}`
  static description = 'Create a new policy class'
  static stubs: Readonly<Record<string, string>> = AUTHORIZATION_STUBS

  handle(): void {
    const name = parseClassName(this.argument('name'), 'Policy')
    const modelOption = this.option<string | null>('model')
    const model = modelOption === null ? undefined : parseClassName(modelOption).className
    const variable = model === undefined ? '' : Str.camel(model)
    this.writeFromStub(
      model === undefined ? 'policy' : 'policy.model',
      `app/Policies/${name.path}.ts`,
      {
        className: name.className,
        model: model ?? '',
        modelVariable: variable,
        modelPlural: model === undefined ? '' : Str.plural(Str.snake(model).replace(/_/g, ' ')),
      },
      { type: 'Policy', force: this.option('force') === true },
    )
    this.report()
  }
}

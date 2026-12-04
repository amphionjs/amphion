import { GeneratorCommand, parseClassName } from '@amphion/cli'
import { ORM_STUBS } from '../stubs.ts'

/** `make:factory PostFactory --model=Post` writes database/factories/PostFactory.ts. */
export default class MakeFactoryCommand extends GeneratorCommand {
  static signature = `make:factory
    {name : The name of the factory}
    {--m|model= : The model the factory makes (default: the name without "Factory")}
    {--force : Overwrite the factory if it already exists}`
  static description = 'Create a new model factory'
  static stubs: Readonly<Record<string, string>> = ORM_STUBS

  handle(): void {
    const name = parseClassName(this.argument('name'), 'Factory')
    const modelOption = this.option<string | null>('model')
    const model = parseClassName(modelOption ?? name.path.replace(/Factory$/, ''))
    this.writeFromStub(
      'factory',
      `database/factories/${name.path}.ts`,
      { className: name.className, model: model.className, modelPath: model.path },
      { type: 'Factory', force: this.option('force') === true },
    )
    this.report()
  }
}

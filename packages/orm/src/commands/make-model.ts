import { GeneratorCommand, parseClassName } from '@amphion/cli'
import { Str } from '@amphion/core'
import { ORM_STUBS } from '../stubs.ts'

/** `BlogPost` → `blog_posts`, as the model's default table. */
function tableFor(className: string): string {
  const words = className.match(/[A-Z]?[a-z0-9]+|[A-Z]+(?![a-z])/g) ?? [className]
  const last = words.pop() ?? className
  return Str.snake([...words, Str.plural(last)].join(''))
}

/**
 * `make:model Post` writes app/Models/Post.ts. Like Laravel: `-m` adds a migration, `-f` a
 * factory, `-s` a seeder, `-c` a controller (`-r` resource, `--api`), and `-a` all of them.
 */
export default class MakeModelCommand extends GeneratorCommand {
  static signature = `make:model
    {name : The name of the model}
    {--a|all : Generate a migration, factory, seeder and resource controller}
    {--m|migration : Create a migration file for the model}
    {--f|factory : Create a factory for the model}
    {--s|seed : Create a seeder for the model}
    {--c|controller : Create a controller for the model}
    {--r|resource : Make the controller a resource controller}
    {--api : Make the controller an API resource controller}
    {--force : Overwrite the model if it already exists}`
  static description = 'Create a new model class'
  static stubs: Readonly<Record<string, string>> = ORM_STUBS

  async handle(): Promise<number> {
    const name = parseClassName(this.argument('name'))
    const all = this.option('all') === true
    const withFactory = all || this.option('factory') === true
    this.writeFromStub(
      withFactory ? 'model.factory' : 'model',
      `app/Models/${name.path}.ts`,
      { className: name.className, path: name.path },
      { type: 'Model', force: this.option('force') === true },
    )
    const quiet = this.wantsJson() ? ['--quiet'] : []
    let code = 0
    if (all || this.option('migration') === true) {
      const table = tableFor(name.className)
      code ||= await this.call('make:migration', [
        `create_${table}_table`,
        `--create=${table}`,
        ...quiet,
      ])
    }
    if (withFactory) {
      code ||= await this.call('make:factory', [
        `${name.path}Factory`,
        `--model=${name.path}`,
        ...quiet,
      ])
    }
    if (all || this.option('seed') === true) {
      code ||= await this.call('make:seeder', [`${name.path}Seeder`, ...quiet])
    }
    if (
      all ||
      this.option('controller') === true ||
      this.option('resource') === true ||
      this.option('api') === true
    ) {
      const flags = this.option('api')
        ? ['--api']
        : all || this.option('resource')
          ? ['--resource']
          : []
      code ||= await this.call('make:controller', [`${name.path}Controller`, ...flags, ...quiet])
    }
    this.report()
    return code
  }
}

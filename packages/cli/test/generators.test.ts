import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addConfigType,
  addImport,
  addProvider,
  InvalidNameException,
  Lyre,
  parseClassName,
  renderStub,
  STUBS,
} from '../src/index.ts'
import { CONFIG_TYPES, PROVIDERS, tempApp } from './helpers.ts'

describe('parseClassName', () => {
  it.each([
    ['Posts', 'Controller', 'PostsController', 'PostsController'],
    ['PostController', 'Controller', 'PostController', 'PostController'],
    ['admin/users', 'Controller', 'UsersController', 'Admin/UsersController'],
    ['Admin\\Users', '', 'Users', 'Admin/Users'],
    ['send-emails', '', 'SendEmails', 'SendEmails'],
    ['APIController', 'Controller', 'APIController', 'APIController'],
    ['Posts.ts', '', 'Posts', 'Posts'],
    ['has space', '', 'HasSpace', 'HasSpace'],
  ])('%s → %s', (input, suffix, className, path) => {
    expect(parseClassName(input, suffix)).toEqual({ className, path })
  })

  it.each(['', '../evil', 'a/../../b', '123', 'naïve$'])('refuses %j', (input) => {
    expect(() => parseClassName(input)).toThrow(InvalidNameException)
  })
})

describe('renderStub', () => {
  it('fills placeholders and leaves unknown ones', () => {
    expect(renderStub('{{ className }} {{className}} {{ other }}', { className: 'A' })).toBe(
      'A A {{ other }}',
    )
  })
})

describe('make:controller', () => {
  it('writes a plain controller, adding the suffix', async () => {
    const { app, read } = tempApp()
    const { exitCode, output } = await Lyre.call(app, 'make:controller Photos')
    expect(exitCode).toBe(0)
    expect(output).toBe(
      'Controller [app/Http/Controllers/PhotosController.ts] created successfully.\n',
    )
    expect(read('app/Http/Controllers/PhotosController.ts')).toContain(
      'export default class PhotosController {',
    )
  })

  it('writes the seven resource actions with --resource', async () => {
    const { app, read } = tempApp()
    await Lyre.call(app, 'make:controller Photos --resource')
    const source = read('app/Http/Controllers/PhotosController.ts')
    for (const action of ['index', 'create', 'store', 'show', 'edit', 'update', 'destroy']) {
      expect(source).toContain(`async ${action}(ctx: HttpContext)`)
    }
    expect(source).toContain("Route.resource('photos', PhotosController)")
    expect(source).toContain('ctx.params.photo.')
  })

  it('writes five actions with --api, and handle() with --invokable', async () => {
    const { app, read } = tempApp()
    await Lyre.call(app, 'make:controller UserProfile --api')
    const api = read('app/Http/Controllers/UserProfileController.ts')
    expect(api).not.toContain('async create(')
    expect(api).toContain("Route.apiResource('user-profiles', UserProfileController)")
    expect(api).toContain('ctx.params.user_profile.')
    await Lyre.call(app, 'make:controller Admin/ShowDashboard -i')
    expect(read('app/Http/Controllers/Admin/ShowDashboardController.ts')).toContain(
      'async handle(ctx: HttpContext)',
    )
  })

  it('refuses to overwrite without --force', async () => {
    const { app, read, dir } = tempApp()
    await Lyre.call(app, 'make:controller Photos')
    writeFileSync(join(dir, 'app/Http/Controllers/PhotosController.ts'), 'mine')
    const again = await Lyre.call(app, 'make:controller Photos')
    expect(again.exitCode).toBe(1)
    expect(again.errorOutput).toContain(
      'E_FILE_EXISTS: Controller [app/Http/Controllers/PhotosController.ts] already exists.',
    )
    expect(read('app/Http/Controllers/PhotosController.ts')).toBe('mine')
    expect((await Lyre.call(app, 'make:controller Photos --force')).exitCode).toBe(0)
    expect(read('app/Http/Controllers/PhotosController.ts')).not.toBe('mine')
  })

  it('lists the files written with --json', async () => {
    const { app } = tempApp()
    const { output } = await Lyre.call(app, 'make:controller Photos --json')
    expect(JSON.parse(output)).toEqual({ created: ['app/Http/Controllers/PhotosController.ts'] })
  })
})

describe('the other generators', () => {
  it.each([
    [
      'make:middleware EnsureTokenIsValid',
      'app/Http/Middleware/EnsureTokenIsValid.ts',
      'next: NextFn',
    ],
    [
      'make:request StorePostRequest',
      'app/Http/Requests/StorePostRequest.ts',
      'extends FormRequest',
    ],
    ['make:rule Uppercase', 'app/Rules/Uppercase.ts', 'implements ValidationRule'],
    [
      'make:exception PaymentDeclinedException',
      'app/Exceptions/PaymentDeclinedException.ts',
      "'E_PAYMENT_DECLINED'",
    ],
    [
      'make:command SendEmails',
      'app/Console/Commands/SendEmails.ts',
      "static signature = 'app:send-emails'",
    ],
    [
      'make:command Report --command=report:send',
      'app/Console/Commands/Report.ts',
      "'report:send'",
    ],
    ['make:test Users', 'tests/Feature/Users.test.ts', "describe('Users'"],
    ['make:test MathTest --unit', 'tests/Unit/Math.test.ts', "describe('Math'"],
  ])('%s', async (command, path, expected) => {
    const { app, read } = tempApp()
    const { exitCode } = await Lyre.call(app, command)
    expect(exitCode).toBe(0)
    expect(read(path)).toContain(expected)
  })

  it('make:provider writes the provider and registers it', async () => {
    const { app, read } = tempApp({ 'bootstrap/providers.ts': PROVIDERS })
    const { output } = await Lyre.call(app, 'make:provider RiakServiceProvider')
    expect(output).toContain('[bootstrap/providers.ts] updated.')
    expect(read('app/Providers/RiakServiceProvider.ts')).toContain('extends ServiceProvider')
    const providers = read('bootstrap/providers.ts')
    expect(providers).toContain(
      "import AppServiceProvider from '#app/Providers/AppServiceProvider.ts'\nimport RiakServiceProvider from '#app/Providers/RiakServiceProvider.ts'\n",
    )
    expect(providers).toContain('  AppServiceProvider,\n  RiakServiceProvider,\n] satisfies')
    // Running it again (with --force) does not register it twice.
    await Lyre.call(app, 'make:provider RiakServiceProvider --force')
    expect(read('bootstrap/providers.ts')).toBe(providers)
  })

  it('make:provider explains what to add when the list cannot be found', async () => {
    const { app } = tempApp({ 'bootstrap/providers.ts': 'export const providers = []\n' })
    const { exitCode, errorOutput } = await Lyre.call(app, 'make:provider Riak')
    expect(exitCode).toBe(0)
    expect(errorOutput).toContain('Could not update bootstrap/providers.ts automatically.')
    expect(errorOutput).toContain("import Riak from '#app/Providers/Riak.ts'")
  })

  it('make:config writes the file and types it', async () => {
    const { app, read } = tempApp({ 'types/config.ts': CONFIG_TYPES })
    await Lyre.call(app, 'make:config mail')
    await Lyre.call(app, 'make:config feature-flags')
    expect(read('config/mail.ts')).toContain('export default defineConfig({')
    expect(
      read('types/config.ts'),
    ).toBe(`// Types \`config('app.name')\` and friends. Add one line per file in config/.
import type app from '#config/app.ts'
import type featureFlags from '#config/feature-flags.ts'
import type mail from '#config/mail.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    app: typeof app
    mail: typeof mail
    'feature-flags': typeof featureFlags
  }
}
`)
  })

  it('make:config creates types/config.ts when it is missing', async () => {
    const { app, read } = tempApp()
    await Lyre.call(app, 'make:config default')
    expect(read('types/config.ts')).toContain('default: typeof defaultConfig')
    expect(read('types/config.ts')).toContain("import type defaultConfig from '#config/default.ts'")
  })

  it('make:config refuses odd names', async () => {
    const { app } = tempApp()
    const { errorOutput } = await Lyre.call(app, 'make:config ../evil')
    expect(errorOutput).toContain('E_INVALID_NAME')
  })
})

describe('stub:publish', () => {
  it('copies the stubs, which then take precedence', async () => {
    const { app, read, dir } = tempApp()
    const { output } = await Lyre.call(app, 'stub:publish')
    expect(output).toBe(`Published ${Object.keys(STUBS).length} stubs to stubs/.\n`)
    expect(read('stubs/controller.stub')).toBe(STUBS.controller)
    writeFileSync(join(dir, 'stubs/controller.stub'), '// ours: {{ className }}\n')
    await Lyre.call(app, 'make:controller Photos')
    expect(read('app/Http/Controllers/PhotosController.ts')).toBe('// ours: PhotosController\n')
    // Published stubs are kept unless --force.
    await Lyre.call(app, 'stub:publish')
    expect(read('stubs/controller.stub')).toBe('// ours: {{ className }}\n')
    await Lyre.call(app, 'stub:publish --force')
    expect(read('stubs/controller.stub')).toBe(STUBS.controller)
    expect(existsSync(join(dir, 'stubs/test.unit.stub'))).toBe(true)
  })
})

describe('inserts', () => {
  it('adds imports in sorted position, or after the header comment', () => {
    const source = "import a from '#app/a.ts'\nimport c from '#app/c.ts'\n\nexport {}\n"
    expect(addImport(source, "import b from '#app/b.ts'")).toBe(
      "import a from '#app/a.ts'\nimport b from '#app/b.ts'\nimport c from '#app/c.ts'\n\nexport {}\n",
    )
    expect(addImport(source, "import d from '#app/d.ts'")).toContain(
      "import c from '#app/c.ts'\nimport d from '#app/d.ts'\n",
    )
    expect(addImport('// Header\nexport {}\n', "import x from 'x'")).toBe(
      "// Header\nimport x from 'x'\n\nexport {}\n",
    )
    expect(addImport(source, "import a from '#app/a.ts'")).toBe(source)
  })

  it('adds providers to one-line, empty and multi-line lists', () => {
    expect(addProvider('export default [A] satisfies X\n', 'B', '#app/B.ts')).toBe(
      "import B from '#app/B.ts'\n\nexport default [A, B] satisfies X\n",
    )
    expect(addProvider('export default []\n', 'B', '#app/B.ts')).toContain(
      'export default [\n  B,\n]',
    )
    expect(
      addProvider(PROVIDERS, 'AppServiceProvider', '#app/Providers/AppServiceProvider.ts'),
    ).toBe(PROVIDERS)
    expect(addProvider('const x = 1\n', 'B', '#app/B.ts')).toBeUndefined()
  })

  it('adds config types to an empty interface, and leaves existing ones', () => {
    const empty = "declare module '@amphion/core' {\n  interface ConfigRegistry {}\n}\n"
    expect(addConfigType(empty, 'mail', 'mail')).toBe(
      "import type mail from '#config/mail.ts'\n\ndeclare module '@amphion/core' {\n  interface ConfigRegistry {\n    mail: typeof mail\n  }\n}\n",
    )
    expect(addConfigType(CONFIG_TYPES, 'app', 'app')).toBe(CONFIG_TYPES)
    expect(addConfigType('export {}\n', 'mail', 'mail')).toBeUndefined()
  })
})

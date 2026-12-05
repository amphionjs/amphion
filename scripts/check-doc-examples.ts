/**
 * Type-checks the code examples in docs/ (AGENTS.md, "Definition of done": doc examples
 * type-check). Run by CI next to the docs build.
 *
 * Every ```ts block that has an `import` is a complete example. Each page gets its own scratch
 * app inside the playground (the create-amphion template, so `@amphion/*` resolves to the
 * workspace source), its examples are written into it, and `tsc --noEmit` checks it. Errors are
 * reported at their line in the Markdown.
 *
 * - A block whose first line names a file (`// app/Http/Controllers/UsersController.ts`) is
 *   written to that path, so the page's other examples can import it. If the path is taken (by
 *   the template or an earlier example), it is written next to it under another name.
 * - A block with `declare module` (a typed registry) is checked on its own, because it would
 *   narrow `route()` or `config()` for every other example.
 * - An `#app/...` (or `#config`, `#database`, `#routes`, `#bootstrap`) module that an example
 *   imports but the page does not define gets a stub whose exports are typed `any`. Stubs of
 *   models, factories, seeders and commands extend the real base class, so relations and
 *   factories accept them.
 * - A block right after `<!-- fragment -->` is skipped: use it for snippets that are
 *   deliberately incomplete, such as a few calls on variables defined elsewhere.
 *
 * Usage: node scripts/check-doc-examples.ts [--keep]   (--keep leaves the scratch apps)
 */
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

const root = join(import.meta.dirname, '..')
const docsDir = join(root, 'docs')
const scratchRoot = join(root, 'apps', 'playground', '.lyre-tmp', 'doc-examples')
const template = join(root, 'packages', 'create-amphion', 'template')
const tsc = join(root, 'node_modules', '.bin', 'tsc')
const keep = process.argv.includes('--keep')

interface Block {
  /** The line of the first code line in the Markdown file (1-based). */
  line: number
  code: string
}

interface Example extends Block {
  /** Where the example is written, relative to the page's scratch app. */
  file: string
  /** Checked on its own (it augments a typed registry). */
  isolated: boolean
}

const NAMED_FILE =
  /^\/\/ ((?:app|bootstrap|config|database|routes|types|tests)\/[\w./-]+\.ts|lyre\.ts|server\.ts)\s*(?:\(|$)/
// The clause may span lines (`import {\n a,\n b } from`), but never another import's `from`.
const STATIC_IMPORT =
  /^import\s+(?:type\s+)?((?:(?!\bfrom\s+')[\s\S])*?)\s+from\s+'(#(?:app|bootstrap|config|database|routes)\/[^']+)'/gm
const DYNAMIC_IMPORT = /import\(\s*'(#(?:app|bootstrap|config|database|routes)\/[^']+)'\s*\)/g

/** Markdown files under docs/, without the VitePress folders and node_modules. */
function markdownFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...markdownFiles(path))
    else if (entry.name.endsWith('.md')) files.push(path)
  }
  return files.sort()
}

/** The ```ts blocks of a Markdown file that are complete examples. */
function blocksIn(path: string): Block[] {
  const lines = readFileSync(path, 'utf8').split('\n')
  const found: Block[] = []
  for (let index = 0; index < lines.length; index++) {
    if (lines[index]?.trim() !== '```ts') continue
    const start = index + 1
    let end = start
    while (end < lines.length && lines[end]?.trim() !== '```') end++
    const code = lines.slice(start, end).join('\n')
    const previous = lines
      .slice(0, index)
      .reverse()
      .find((line) => line.trim() !== '')
    if (previous?.trim() !== '<!-- fragment -->' && /^import\s/m.test(code)) {
      found.push({ line: start + 1, code: `${code}\n` })
    }
    index = end
  }
  return found
}

/**
 * A stub module. The default export is a class whose members are all `any` (so `resolve(Stub)`
 * keeps a usable type), with the members framework types require spelled out: `handle`
 * (middleware), `app` (providers), `findOrFail` (route model binding), `signature` (lyre
 * commands). Named exports are `any`,
 * usable as a value and as a type.
 */
function stub(file: string, names: { default: boolean; named: Set<string> }): string {
  const lines = ['// Stub made by scripts/check-doc-examples.ts.']
  if (names.default && /\/Commands\//.test(file)) {
    // Command has private fields, so only a real subclass type-checks as a command.
    lines.push(
      "import { Command } from '@amphion/cli'",
      'export default class Stub extends Command {',
      "  static signature = 'stub'",
      '}',
    )
  } else if (names.default && file === 'app/Models/User.ts') {
    // Apps' User model extends Authenticatable, so guards and gates accept it.
    lines.push(
      "import { Authenticatable } from '@amphion/auth'",
      'export default class Stub extends Authenticatable {',
      '  [key: string]: any',
      '  static [key: string]: any',
      '  static newFactory(): any {',
      '    return undefined',
      '  }',
      '}',
    )
  } else if (names.default && /^app\/Models\//.test(file)) {
    lines.push(
      "import { Model } from '@amphion/orm'",
      'export default class Stub extends Model {',
      '  [key: string]: any',
      '  static [key: string]: any',
      '  static newFactory(): any {',
      '    return undefined',
      '  }',
      '}',
    )
  } else if (names.default && /^database\/factories\//.test(file)) {
    lines.push(
      "import { Factory } from '@amphion/orm'",
      'export default class Stub extends Factory<any> {',
      '  [key: string]: any',
      '  model: any',
      '  definition(): any {',
      '    return {}',
      '  }',
      '}',
    )
  } else if (names.default && /^database\/seeders\//.test(file)) {
    lines.push(
      "import { Seeder } from '@amphion/database'",
      'export default class Stub extends Seeder {',
      '  async run(): Promise<void> {}',
      '}',
    )
  } else if (names.default) {
    lines.push(
      'export default class Stub {',
      '  [key: string]: any',
      '  static [key: string]: any',
      '  static findOrFail: any',
      '  static signature: any',
      '  handle: any',
      '  app: any',
      '  constructor(..._args: any[]) {}',
      '}',
    )
  }
  for (const name of names.named) {
    lines.push(`export type ${name} = any`, `export const ${name}: any = undefined`)
  }
  return `${lines.join('\n')}\n`
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** Runs tsc on a config and returns its error lines. */
function typeCheck(project: string): string[] {
  const result = spawnSync(tsc, ['--noEmit', '--pretty', 'false', '-p', project], {
    cwd: dirname(project),
    encoding: 'utf8',
  })
  if (result.status === 0) return []
  return `${result.stdout}${result.stderr}`.split('\n').filter((line) => line.trim() !== '')
}

const COMPILER_OPTIONS = {
  noEmit: true,
  allowImportingTsExtensions: true,
  rewriteRelativeImportExtensions: false,
  declaration: false,
  declarationMap: false,
  isolatedDeclarations: false,
}

rmSync(scratchRoot, { recursive: true, force: true })
const problems: string[] = []
let checked = 0
let pages = 0

for (const path of markdownFiles(docsDir)) {
  const blocks = blocksIn(path)
  if (blocks.length === 0) continue
  pages++
  const doc = relative(root, path)
  const slug = doc
    .replace(/^docs\//, '')
    .replace(/\.md$/, '')
    .replace(/[/\\]/g, '-')
  const app = join(scratchRoot, slug)

  // The page's scratch app: the template, without its typed registries (types/) and the files
  // that rely on them, and with the repo's compiler settings so @amphion/* resolves to the
  // workspace source.
  cpSync(template, app, { recursive: true })
  // The template's User model goes too: examples use `User` loosely (roles, is_admin...), so it is
  // always the permissive stub below, which extends Authenticatable like the real one.
  for (const path of [
    'types',
    'server.ts',
    'tests',
    'app/Models/User.ts',
    'database/factories/UserFactory.ts',
    'database/seeders/DatabaseSeeder.ts',
  ]) {
    rmSync(join(app, path), { recursive: true, force: true })
  }

  const examples: Example[] = blocks.map((block, index) => {
    const named = NAMED_FILE.exec(block.code.split('\n')[0] ?? '')?.[1]
    let file = `examples/example-${index + 1}.ts`
    if (named !== undefined) {
      file = existsSync(join(app, named))
        ? join(dirname(named), `${basename(named, '.ts')}.example-${index + 1}.ts`)
        : named
    }
    const example = { ...block, file, isolated: /^declare module /m.test(block.code) }
    write(join(app, file), block.code)
    return example
  })

  // Stubs for the app modules the page imports but does not define.
  const wanted = new Map<string, { default: boolean; named: Set<string> }>()
  const want = (specifier: string) => {
    const file = specifier.replace(/^#/, '')
    if (existsSync(join(app, file))) return undefined
    const entry = wanted.get(file) ?? { default: false, named: new Set<string>() }
    wanted.set(file, entry)
    return entry
  }
  // The template's config/auth.ts and seeder import the User model.
  const user = want('#app/Models/User.ts')
  if (user !== undefined) user.default = true
  for (const example of examples) {
    for (const [, clause = '', specifier = ''] of example.code.matchAll(STATIC_IMPORT)) {
      const entry = want(specifier)
      if (entry === undefined) continue
      for (const part of (/\{([^}]*)\}/.exec(clause)?.[1] ?? '').split(',')) {
        const name = part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
          ?.trim()
        if (name) entry.named.add(name)
      }
      if (
        clause
          .replace(/\{[^}]*\}/, '')
          .replace(/,/g, '')
          .trim() !== ''
      )
        entry.default = true
    }
    for (const [, specifier = ''] of example.code.matchAll(DYNAMIC_IMPORT)) {
      const entry = want(specifier)
      if (entry !== undefined) entry.default = true
    }
  }
  for (const [file, names] of wanted) write(join(app, file), stub(file, names))

  // One program for the page, and one for each example that augments a registry.
  const isolated = examples.filter((example) => example.isolated)
  const projects: string[] = []
  write(
    join(app, 'tsconfig.json'),
    JSON.stringify({
      extends: '../../../../../tsconfig.base.json',
      compilerOptions: COMPILER_OPTIONS,
      include: ['**/*.ts'],
      exclude: isolated.map((example) => example.file),
    }),
  )
  projects.push(join(app, 'tsconfig.json'))
  for (const [index, example] of isolated.entries()) {
    const config = join(app, `tsconfig.isolated-${index + 1}.json`)
    write(
      config,
      JSON.stringify({
        extends: '../../../../../tsconfig.base.json',
        compilerOptions: COMPILER_OPTIONS,
        files: [example.file],
      }),
    )
    projects.push(config)
  }

  const byFile = new Map(examples.map((example) => [example.file, example]))
  const seen = new Set<string>()
  for (const project of projects) {
    for (const line of typeCheck(project)) {
      const match = /^(.+?)\((\d+),(\d+)\): (error .*)$/.exec(line)
      let message = line
      if (match !== null) {
        const file = relative(app, join(app, match[1] ?? ''))
          .split('\\')
          .join('/')
        const example = byFile.get(file)
        message = example
          ? `${doc}:${example.line + Number(match[2]) - 1}:${match[3]} ${match[4]}`
          : `${doc} (${file}:${match[2]}) ${match[4]}`
      }
      if (!seen.has(message)) problems.push(message)
      seen.add(message)
    }
  }
  checked += examples.length
}

if (!keep) rmSync(scratchRoot, { recursive: true, force: true })
if (problems.length === 0) {
  console.log(`Checked ${checked} examples in ${pages} pages: no type errors.`)
} else {
  console.error(problems.join('\n'))
  console.error(
    `\n${problems.length} problem(s) in the doc examples. Fix them, or mark a deliberately incomplete snippet with <!-- fragment --> on the line before it.`,
  )
  process.exitCode = 1
}

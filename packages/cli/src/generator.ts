import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, sep } from 'node:path'
import { Str } from '@amphion/core'
import { Command } from './command.ts'
import { FileExistsException, InvalidNameException } from './errors.ts'
import { STUBS } from './stubs.ts'

/** A class name split into its folder and class. */
export interface ParsedName {
  /** `PostsController` */
  readonly className: string
  /** `Admin/PostsController`: the path under the generator's folder, without an extension. */
  readonly path: string
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/**
 * Turns `admin/posts` into `{ className: 'Posts', path: 'Admin/Posts' }`. Each segment becomes
 * StudlyCase unless it is already a valid name that starts with a capital (so `APIController`
 * stays as typed). `suffix` is appended when missing: `Posts` → `PostsController`.
 */
export function parseClassName(input: string, suffix = ''): ParsedName {
  const segments = input
    .trim()
    .replace(/\.(ts|js)$/, '')
    .split(/[\\/]+/)
    .filter((segment) => segment !== '')
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw new InvalidNameException(`"${input}" is not a valid name.`)
  }
  const names = segments.map((segment) =>
    IDENTIFIER.test(segment) && /^[A-Z]/.test(segment) ? segment : Str.studly(segment),
  )
  let className = names.at(-1) ?? ''
  if (suffix !== '' && !className.endsWith(suffix)) className += suffix
  names[names.length - 1] = className
  for (const name of names) {
    if (!IDENTIFIER.test(name)) throw new InvalidNameException(`"${input}" is not a valid name.`)
  }
  return { className, path: names.join('/') }
}

/** Fills `{{ name }}` placeholders. Unknown placeholders are left as they are. */
export function renderStub(stub: string, values: Readonly<Record<string, string>>): string {
  return stub.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => values[key] ?? match)
}

/**
 * Base class of the `make:*` commands. It reads a stub (the app's `stubs/<name>.stub` first,
 * then the built-in one), fills it in, writes the file, and reports it. Packages that add their
 * own generators (`make:model` in Phase 4) extend it.
 */
export abstract class GeneratorCommand extends Command {
  /** Files written so far, relative to the app root. */
  readonly created: string[] = []

  /**
   * The stub's text: the app's copy in `stubs/` wins over the built-in one. A package's generator
   * brings its own stubs in a static `stubs` field (`static stubs = { model: '...' }`), which
   * `stub:publish` also copies.
   */
  stub(name: string): string {
    const published = this.app.makePath('stubs', `${name}.stub`)
    if (existsSync(published)) return readFileSync(published, 'utf8')
    const own = (this.constructor as { stubs?: Readonly<Record<string, string>> }).stubs?.[name]
    const builtIn = own ?? STUBS[name]
    if (builtIn === undefined) throw new Error(`There is no stub named "${name}".`)
    return builtIn
  }

  /**
   * Writes a file from a stub. Refuses to overwrite an existing file unless `force` is set
   * (`E_FILE_EXISTS`). Prints `Controller [app/Http/Controllers/PostsController.ts] created.`
   */
  writeFromStub(
    stub: string,
    path: string,
    values: Readonly<Record<string, string>>,
    { type, force = false }: { type: string; force?: boolean },
  ): string {
    const absolute = this.app.makePath(path)
    const display = this.relativePath(absolute)
    if (existsSync(absolute) && !force) {
      throw new FileExistsException(`${type} [${display}] already exists.`)
    }
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, renderStub(this.stub(stub), values))
    this.created.push(display)
    this.info(`${type} [${display}] created successfully.`)
    return display
  }

  /**
   * Updates an app file with `transform`. When the file does not have the expected shape
   * (`transform` returns undefined), prints `manual` instead of failing.
   */
  updateFile(
    path: string,
    transform: (source: string) => string | undefined,
    { manual, create }: { manual: string; create?: () => string },
  ): void {
    const absolute = this.app.makePath(path)
    const display = this.relativePath(absolute)
    if (!existsSync(absolute)) {
      if (create === undefined) {
        this.warn(`${display} was not found. ${manual}`)
        return
      }
      mkdirSync(dirname(absolute), { recursive: true })
      writeFileSync(absolute, create())
      this.created.push(display)
      this.info(`[${display}] created successfully.`)
      return
    }
    const source = readFileSync(absolute, 'utf8')
    const updated = transform(source)
    if (updated === undefined) {
      this.warn(`Could not update ${display} automatically. ${manual}`)
      return
    }
    if (updated === source) return
    writeFileSync(absolute, updated)
    this.info(`[${display}] updated.`)
  }

  /** A path relative to the app root, with forward slashes. */
  relativePath(absolute: string): string {
    return relative(this.app.basePath, absolute).split(sep).join('/')
  }

  /** With `--json`, prints the files written. Generators call it at the end of `handle()`. */
  report(): void {
    if (this.wantsJson()) this.json({ created: this.created })
  }
}

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough, type Readable, Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { type Application, Exception } from '@amphion/core'
import { bindCommand, Command, type CommandClass } from './command.ts'
import { builtInCommands } from './commands/index.ts'
import { CommandNotFoundException, PromptCancelledException } from './errors.ts'
import { Output } from './output.ts'
import { parseInput } from './parse.ts'
import { ClackPrompter, NonInteractivePrompter, type Prompter } from './prompts.ts'
import { type CommandDefinition, parseSignature } from './signature.ts'
import { frameworkVersion, suggest } from './support.ts'

/** A command class, or a loader that imports a module whose default export is one. */
export type CommandEntry = CommandClass | (() => Promise<{ default: CommandClass }>)

/** How {@link ConsoleKernel.run} reads and writes. */
export interface RunOptions {
  stdout?: Writable
  stderr?: Writable
  stdin?: Readable
  /** Answers prompts. Default: interactive prompts in a terminal, defaults otherwise. */
  prompter?: Prompter
  /** Terminal width for tables. */
  columns?: number
  /** Terminate the app when the command ends. `Lyre.handle()` does; `Lyre.call()` does not. */
  terminate?: boolean
}

/** A provider that contributes commands through a `commands` field. */
interface ProviderWithCommands {
  commands?: readonly CommandEntry[]
}

const kernels = new WeakMap<Application, ConsoleKernel>()

/**
 * Finds and runs lyre commands for one application. Commands come from, in order (a later one
 * with the same name wins):
 *
 * 1. the built-in commands of `@amphion/cli`;
 * 2. the `commands` field of each registered service provider;
 * 3. the files in `app/Console/Commands` (each default export that extends `Command`);
 * 4. closure commands defined in `routes/console.ts` with `Lyre.command()`.
 */
export class ConsoleKernel {
  /** The kernel of an application, created on first use. */
  static for(app: Application): ConsoleKernel {
    let kernel = kernels.get(app)
    if (kernel === undefined) {
      kernel = new ConsoleKernel(app)
      kernels.set(app, kernel)
    }
    return kernel
  }

  readonly app: Application
  readonly #registered: CommandClass[] = []
  readonly #definitions = new WeakMap<CommandClass, CommandDefinition>()
  #commands: Promise<Map<string, CommandClass>> | undefined

  constructor(app: Application) {
    this.app = app
  }

  /** Adds a command in code (closure commands use this). */
  register(command: CommandClass): void {
    this.#registered.push(command)
    this.#commands = undefined
  }

  /** The parsed signature of a command class. */
  definition(command: CommandClass): CommandDefinition {
    let definition = this.#definitions.get(command)
    if (definition === undefined) {
      definition = parseSignature(command.signature)
      this.#definitions.set(command, definition)
    }
    return definition
  }

  /** Every command, by name. Boots the app first if needed. */
  async commands(): Promise<ReadonlyMap<string, CommandClass>> {
    await this.#boot()
    this.#commands ??= this.#discover()
    return this.#commands
  }

  /** A command by name, or `E_COMMAND_NOT_FOUND` with suggestions. */
  async find(name: string): Promise<CommandClass> {
    const commands = await this.commands()
    const command = commands.get(name)
    if (command !== undefined) return command
    const close = suggest(
      name,
      [...commands.keys()].filter((key) => !commands.get(key)?.hidden),
    )
    throw new CommandNotFoundException(`Command "${name}" is not defined.`, {
      ...(close.length > 0 ? { help: `Did you mean ${close.join(', ')}?` } : {}),
    })
  }

  /**
   * Runs a command line (`['make:controller', 'Posts', '--resource']`) and returns its exit
   * code. Errors are printed, never thrown.
   */
  async run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
    let name = argv[0]
    let rest = argv.slice(1)
    if (name === undefined || name.startsWith('-')) {
      rest = [...argv]
      name = 'list'
      if (hasFlag(rest, '--version', '-V')) name = 'version'
    }
    const output = new Output({
      stdout: options.stdout ?? process.stdout,
      stderr: options.stderr ?? process.stderr,
      quiet: hasFlag(rest, '--quiet', '-q'),
      json: hasFlag(rest, '--json'),
      verbose: hasFlag(rest, '--verbose', '-v'),
      ...(options.columns === undefined ? {} : { columns: options.columns }),
    })

    let code: number
    try {
      code = await this.#execute(name, rest, output, options)
    } catch (error) {
      renderError(output, error)
      code = 1
    }

    if (options.terminate) {
      try {
        await this.app.terminate()
      } catch (error) {
        renderError(output, error)
        code = 1
      }
    }
    return code
  }

  async #execute(
    name: string,
    rest: string[],
    output: Output,
    options: RunOptions,
  ): Promise<number> {
    if (name === 'version') {
      if (output.json) output.writeJson({ name: 'Amphion', version: frameworkVersion() })
      else output.line(`Amphion Framework ${frameworkVersion()}`)
      return 0
    }

    const commands = await this.commands()
    if (!commands.has(name) && [...commands.keys()].some((key) => key.startsWith(`${name}:`))) {
      // `lyre make` lists the make:* commands.
      return this.#execute('list', [name, ...rest], output, options)
    }

    const command = await this.find(name)
    if (name !== 'help' && hasFlag(rest, '--help', '-h')) {
      return this.#execute(
        'help',
        [name, ...rest.filter((arg) => arg !== '--help' && arg !== '-h')],
        output,
        options,
      )
    }

    const definition = this.definition(command)
    const input = parseInput(definition, rest)
    const interactive =
      options.prompter === undefined &&
      input.options['no-interaction'] !== true &&
      ((options.stdin ?? process.stdin) as { isTTY?: boolean }).isTTY === true &&
      (options.stdout ?? process.stdout) === process.stdout
    const prompter =
      options.prompter ??
      (interactive
        ? new ClackPrompter({
            ...(options.stdin ? { input: options.stdin } : {}),
            output: output.json ? output.stderr : output.stdout,
          })
        : new NonInteractivePrompter())

    const instance = await this.app.makeAsync(command)
    bindCommand(instance, {
      app: this.app,
      kernel: this,
      definition,
      input,
      output,
      prompter,
      stdin: options.stdin ?? process.stdin,
    })
    if (command.startApp) await this.app.start()

    const handler = instance as unknown as { handle?: (...args: unknown[]) => unknown }
    if (typeof handler.handle !== 'function') {
      throw new Error(`The command ${command.name} has no handle() method.`)
    }
    const result = await this.app.call(
      handler as { handle: (...args: unknown[]) => unknown },
      'handle',
    )
    return typeof result === 'number' ? result : 0
  }

  async #boot(): Promise<void> {
    if (this.app.isBooted()) return
    this.app.setRunningInConsole()
    await this.app.boot()
  }

  async #discover(): Promise<Map<string, CommandClass>> {
    const found: CommandClass[] = []
    for (const entry of builtInCommands) found.push(await load(entry))
    for (const provider of this.app.providers) {
      const entries = (provider as ProviderWithCommands).commands
      if (!Array.isArray(entries)) continue
      for (const entry of entries as readonly CommandEntry[]) found.push(await load(entry))
    }
    found.push(...(await this.#appCommands()))
    found.push(...(await this.#loadConsoleRoutes()))
    found.push(...this.#registered)

    const commands = new Map<string, CommandClass>()
    for (const command of found) commands.set(this.definition(command).name, command)
    return commands
  }

  async #appCommands(): Promise<CommandClass[]> {
    const dir = this.app.appPath('Console', 'Commands')
    if (!existsSync(dir)) return []
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(ts|js|mjs)$/.test(file) && !/\.(d|test|spec)\.(ts|js|mjs)$/.test(file))
      .sort()
    const commands: CommandClass[] = []
    for (const file of files) {
      const module = (await import(pathToFileURL(join(dir, file)).href)) as { default?: unknown }
      if (isCommandClass(module.default)) commands.push(module.default)
    }
    return commands
  }

  /**
   * Imports `routes/console.ts` and returns the closure commands it defines. A module runs only
   * once per process, so the commands are kept by file and reused by later apps (tests).
   */
  async #loadConsoleRoutes(): Promise<CommandClass[]> {
    for (const file of ['console.ts', 'console.js']) {
      const path = this.app.routesPath(file)
      if (!existsSync(path)) continue
      const cached = consoleRoutes.get(path)
      if (cached !== undefined) return cached
      const previous = collecting
      const collected: CommandClass[] = []
      collecting = collected
      try {
        await import(pathToFileURL(path).href)
      } finally {
        collecting = previous
      }
      consoleRoutes.set(path, collected)
      return collected
    }
    return []
  }
}

/** Closure commands defined by each `routes/console.ts` file, by path. */
const consoleRoutes = new Map<string, CommandClass[]>()

/** Where `Lyre.command()` puts commands while a `routes/console.ts` file is imported. */
let collecting: CommandClass[] | undefined

function isCommandClass(value: unknown): value is CommandClass {
  return (
    typeof value === 'function' &&
    value.prototype instanceof Command &&
    typeof (value as { signature?: unknown }).signature === 'string'
  )
}

async function load(entry: CommandEntry): Promise<CommandClass> {
  if (isCommandClass(entry)) return entry
  const module = await (entry as () => Promise<{ default: CommandClass }>)()
  if (!isCommandClass(module.default)) {
    throw new TypeError(
      'A command loader must import a module whose default export extends Command.',
    )
  }
  return module.default
}

/** True when a flag appears before `--`. */
function hasFlag(argv: readonly string[], ...flags: string[]): boolean {
  for (const arg of argv) {
    if (arg === '--') return false
    if (flags.includes(arg)) return true
    // Combined short flags: -qn
    if (/^-[a-zA-Z]{2,}$/.test(arg)) {
      for (const flag of flags) {
        if (/^-[a-zA-Z]$/.test(flag) && arg.includes(flag.slice(1))) return true
      }
    }
  }
  return false
}

/** Prints an error as `E_CODE: message` plus its hint (and the stack with `-v`). */
export function renderError(output: Output, error: unknown): void {
  if (error instanceof PromptCancelledException) {
    output.error('Cancelled.')
    return
  }
  if (error instanceof AggregateError) {
    output.error(error.message)
    for (const inner of error.errors) renderError(output, inner)
    return
  }
  if (error instanceof Exception && error.code !== undefined) {
    if (output.json) {
      output.writeJson({
        error: { code: error.code, message: error.message, help: error.help ?? null },
      })
    }
    output.error(`${error.code}: ${error.message}`)
    if (error.help) output.stderr.write(`${error.help}\n`)
    if (output.verbose && error.stack) output.stderr.write(`${error.stack}\n`)
    return
  }
  const text = error instanceof Error ? (error.stack ?? String(error)) : String(error)
  if (output.json) {
    output.writeJson({
      error: {
        code: null,
        message: error instanceof Error ? error.message : String(error),
        help: null,
      },
    })
  }
  output.error(text)
}

/** Options for {@link Lyre.call}. */
export interface CallOptions {
  /** Answers prompts. Default: none can be answered, so prompts return their defaults. */
  prompter?: Prompter
  /** Terminal width for tables. Default: 100. */
  columns?: number
  /** Text the command reads from stdin (such as lines typed into `tinker`). */
  input?: string
}

/** What {@link Lyre.call} returns. */
export interface CallResult {
  exitCode: number
  /** Everything written to stdout. */
  output: string
  /** Everything written to stderr. */
  errorOutput: string
}

/** A closure command's handler. `this` is the command too, as in Laravel. */
export type ClosureHandler = (this: ClosureCommand, command: ClosureCommand) => unknown

/** A command defined with `Lyre.command()` in `routes/console.ts`. */
export class ClosureCommand extends Command {
  static signature = ''
  static description = ''
  static hidden = false
  static handler: ClosureHandler = () => {}

  handle(): unknown {
    const handler = (this.constructor as typeof ClosureCommand).handler
    return handler.call(this, this)
  }
}

/** Returned by `Lyre.command()`, to describe the command. */
export class PendingClosureCommand {
  readonly command: typeof ClosureCommand

  constructor(command: typeof ClosureCommand) {
    this.command = command
  }

  /** The description shown by `list`, like Laravel's `->purpose()`. */
  purpose(description: string): this {
    this.command.description = description
    return this
  }

  /** Alias of {@link purpose}. */
  describe(description: string): this {
    return this.purpose(description)
  }

  /** Leaves the command out of `list`. */
  hidden(hidden = true): this {
    this.command.hidden = hidden
    return this
  }
}

/**
 * The console entry points, like Laravel's `Artisan` facade.
 *
 * ```ts
 * // lyre.ts
 * import { Lyre } from '@amphion/cli'
 * import app from '#bootstrap/app.ts'
 *
 * await Lyre.handle(app, process.argv.slice(2))
 * ```
 */
/** The shape of {@link Lyre}. */
export interface LyreFacade {
  handle(app: Application, argv?: readonly string[]): Promise<number>
  call(
    app: Application,
    command: string | readonly string[],
    options?: CallOptions,
  ): Promise<CallResult>
  command(signature: string, handler: ClosureHandler): PendingClosureCommand
}

export const Lyre: LyreFacade = {
  /**
   * Runs the command named in `argv`, sets `process.exitCode`, and terminates the app. This is
   * what `lyre.ts` calls.
   */
  async handle(app: Application, argv: readonly string[] = process.argv.slice(2)): Promise<number> {
    // `node lyre.ts route:list | head` closes stdout early. That is not an error: exit quietly
    // instead of crashing with EPIPE. The error arrives after the writes, possibly once the
    // command has finished, so the listener stays for the life of the process.
    process.stdout.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') throw error
      process.exit(process.exitCode ?? 0)
    })
    const code = await ConsoleKernel.for(app).run(argv, { terminate: true })
    process.exitCode = code
    return code
  },

  /**
   * Runs a command and captures what it prints, like Laravel's `Artisan::call()`. The app stays
   * booted, so tests can call several commands:
   *
   * ```ts
   * const { exitCode, output } = await Lyre.call(app, 'route:list --json')
   * ```
   */
  async call(
    app: Application,
    command: string | readonly string[],
    options: CallOptions = {},
  ): Promise<CallResult> {
    const stdout = capture()
    const stderr = capture()
    const argv = typeof command === 'string' ? splitCommandLine(command) : command
    const exitCode = await ConsoleKernel.for(app).run(argv, {
      stdout: stdout.stream,
      stderr: stderr.stream,
      stdin: stdinFrom(options.input),
      prompter: options.prompter ?? new NonInteractivePrompter(),
      columns: options.columns ?? 100,
    })
    return { exitCode, output: stdout.text(), errorOutput: stderr.text() }
  },

  /**
   * Defines a command with a closure, in `routes/console.ts`:
   *
   * ```ts
   * Lyre.command('greet {name}', function () {
   *   this.info(`Hello, ${this.argument('name')}!`)
   * }).purpose('Greet someone')
   * ```
   */
  command(signature: string, handler: ClosureHandler): PendingClosureCommand {
    if (collecting === undefined) {
      throw new Error(
        'Lyre.command() only works in routes/console.ts, which the lyre kernel loads.',
      )
    }
    const command = class extends ClosureCommand {}
    command.signature = signature
    command.handler = handler
    collecting.push(command)
    return new PendingClosureCommand(command)
  },
}

function stdinFrom(text: string | undefined): Readable {
  const stream = new PassThrough()
  stream.end(text ?? '')
  return stream
}

function capture(): { stream: Writable; text(): string } {
  const chunks: string[] = []
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(chunk.toString())
      callback()
    },
  })
  return { stream, text: () => chunks.join('') }
}

/** Splits `make:controller "Admin/Posts" --resource` into words, honouring quotes. */
export function splitCommandLine(line: string): string[] {
  const words: string[] = []
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g
  for (const match of line.matchAll(pattern)) words.push(match[1] ?? match[2] ?? match[3] ?? '')
  return words
}

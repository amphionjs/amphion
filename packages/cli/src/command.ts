import type { Readable } from 'node:stream'
import type { Application } from '@amphion/core'
import { CommandFailedException, UnknownArgumentException } from './errors.ts'
import type { ConsoleKernel } from './kernel.ts'
import { nullStream, type Output, type ProgressBar, type Style } from './output.ts'
import type { ArgumentValue, CommandInput, OptionValue } from './parse.ts'
import type { AskOptions, Prompter } from './prompts.ts'
import type { CommandDefinition } from './signature.ts'

/** What the kernel hands a command before `handle()` runs. */
export interface CommandContext {
  readonly app: Application
  readonly kernel: ConsoleKernel
  readonly definition: CommandDefinition
  readonly input: CommandInput
  readonly output: Output
  readonly prompter: Prompter
  readonly stdin: Readable
}

/**
 * A command class, as the kernel sees it. Only `signature` is required; the other static
 * fields are optional, so subclasses write them without `override`.
 */
export interface CommandClass {
  new (...args: never[]): Command
  /** The name, arguments and options: `'make:model {name} {--m|migration}'`. */
  signature: string
  /** One line shown by `list`. */
  description?: string
  /** Longer text shown by `help <command>`. */
  help?: string
  /** Hidden commands work but are left out of `list`. */
  hidden?: boolean
  /**
   * Run `app.start()` before `handle()`: providers' `ready()` hooks run, and Ctrl+C shuts the
   * app down cleanly. For long-running commands such as `tinker`.
   */
  startApp?: boolean
  /** A generator's own stubs, by name: `stub()` and `stub:publish` use them. */
  stubs?: Readonly<Record<string, string>>
}

let bind: (command: Command, context: CommandContext) => void

/**
 * Base class for lyre commands, like Laravel's Artisan commands:
 *
 * ```ts
 * import { Command } from '@amphion/cli'
 *
 * export default class SendEmails extends Command {
 *   static signature = 'mail:send {user : The id of the user} {--queue : Queue the email}'
 *   static description = 'Send a marketing email to a user'
 *   static methods = { handle: [Mailer] } as const
 *
 *   async handle(mailer: Mailer) {
 *     await mailer.send(this.argument('user'), { queue: this.option('queue') === true })
 *     this.info('Email sent.')
 *   }
 * }
 * ```
 *
 * Files in `app/Console/Commands` are found automatically. `handle()` is called through the
 * container, so `static inject`, `static methods` and `resolve()` all work. It may return an
 * exit code; returning nothing means 0.
 *
 * Static fields (none needs `override`): `signature` (required), `description`, `help`,
 * `hidden` (left out of `list`) and `startApp` (run providers' `ready()` hooks first, for
 * long-running commands). See {@link CommandClass}.
 */
export abstract class Command {
  #context: CommandContext | undefined

  static {
    bind = (command, context) => {
      command.#context = context
    }
  }

  get #ctx(): CommandContext {
    if (this.#context === undefined) {
      throw new Error(
        `${this.constructor.name} is not running. Run commands with node lyre.ts or Lyre.call().`,
      )
    }
    return this.#context
  }

  /** The kernel running this command. */
  get kernel(): ConsoleKernel {
    return this.#ctx.kernel
  }

  /** The application. */
  get app(): Application {
    return this.#ctx.app
  }

  /** Where interactive input comes from (the terminal, or a stream in tests). */
  get stdin(): Readable {
    return this.#ctx.stdin
  }

  /** The output, for helpers not wrapped below. */
  get output(): Output {
    return this.#ctx.output
  }

  // Input ------------------------------------------------------------------------------------

  /**
   * An argument's value. The type parameter states what the signature guarantees: the default
   * `string` fits a required argument; use `<string | null>` for `{name?}` and `<string[]>`
   * for `{names*}`. An undeclared name throws `E_UNKNOWN_ARGUMENT`.
   */
  argument<T extends ArgumentValue = string>(name: string): T {
    const { input, definition } = this.#ctx
    if (!(name in input.arguments)) {
      throw new UnknownArgumentException(
        `The "${definition.name}" command has no argument "${name}".`,
      )
    }
    return input.arguments[name] as T
  }

  /** Every argument, by name. */
  arguments(): Record<string, ArgumentValue> {
    return { ...this.#ctx.input.arguments }
  }

  /** True when the signature declares the argument. */
  hasArgument(name: string): boolean {
    return name in this.#ctx.input.arguments
  }

  /**
   * An option's value: a boolean for a flag (`{--force}`), a string or null for `{--queue=}`,
   * a list for `{--id=*}`. Narrow it with the type parameter: `this.option<string | null>('queue')`.
   * An undeclared name throws `E_UNKNOWN_ARGUMENT`.
   */
  option<T extends OptionValue = OptionValue>(name: string): T {
    const { input, definition } = this.#ctx
    if (!(name in input.options)) {
      throw new UnknownArgumentException(
        `The "${definition.name}" command has no option "--${name}".`,
      )
    }
    return input.options[name] as T
  }

  /** Every option, by name, including the global ones (`help`, `quiet`, `json`...). */
  options(): Record<string, OptionValue> {
    return { ...this.#ctx.input.options }
  }

  /** True when the signature declares the option, or it is a global one. */
  hasOption(name: string): boolean {
    return name in this.#ctx.input.options
  }

  /** True with `--json`: print one JSON document with {@link json} instead of text. */
  wantsJson(): boolean {
    return this.#ctx.output.json
  }

  // Output -----------------------------------------------------------------------------------

  /** Writes a line, optionally styled (`'bold'`, `['red', 'underline']`). */
  line(text = '', style?: Style): void {
    this.#ctx.output.line(text, style)
  }

  /** A green line. */
  info(text: string): void {
    this.#ctx.output.info(text)
  }

  /** A yellow line. */
  comment(text: string): void {
    this.#ctx.output.comment(text)
  }

  /** A warning, on stderr. */
  warn(text: string): void {
    this.#ctx.output.warn(text)
  }

  /** An error message, on stderr. To stop the command too, use {@link fail}. */
  error(text: string): void {
    this.#ctx.output.error(text)
  }

  /** Empty lines. */
  newLine(count = 1): void {
    this.#ctx.output.newLine(count)
  }

  /** A bordered table. */
  table(headers: readonly string[], rows: readonly (readonly unknown[])[]): void {
    this.#ctx.output.table(headers, rows)
  }

  /** Prints a value as JSON on stdout: the result of a command run with `--json`. */
  json(value: unknown): void {
    this.#ctx.output.writeJson(value)
  }

  /** A progress bar: `const bar = this.progress(items.length); bar.advance(); bar.finish()`. */
  progress(total: number): ProgressBar {
    return this.#ctx.output.progress(total)
  }

  /** Stops the command with an error message and exit code 1. */
  fail(message: string): never {
    throw new CommandFailedException(message)
  }

  // Prompts ----------------------------------------------------------------------------------

  /** Asks for text. Without a terminal it returns the default, or fails if there is none. */
  ask(question: string, options?: AskOptions): Promise<string> {
    return this.#ctx.prompter.ask(question, options)
  }

  /** Asks for text without echoing it, such as a password. */
  secret(question: string): Promise<string> {
    return this.#ctx.prompter.secret(question)
  }

  /** Asks a yes/no question. Without a terminal it returns the default (false). */
  confirm(question: string, defaultValue = false): Promise<boolean> {
    return this.#ctx.prompter.confirm(question, defaultValue)
  }

  /** Asks the user to pick one of the choices. */
  choice<T extends string>(question: string, choices: readonly T[], defaultValue?: T): Promise<T> {
    return this.#ctx.prompter.choice(question, choices, defaultValue)
  }

  /**
   * Laravel's `confirmToProceed()`: in production, asks before a destructive command runs,
   * unless `--force` was passed. Without a terminal the answer is no. Returns whether to go on.
   */
  async confirmToProceed(warning = 'The application is in production.'): Promise<boolean> {
    if (!this.app.isProduction()) return true
    if (this.hasOption('force') && this.option('force') === true) return true
    this.warn(warning)
    if (await this.confirm('Do you really wish to run this command?', false)) return true
    this.comment('Command cancelled. Pass --force to run it in production.')
    return false
  }

  // Other commands ---------------------------------------------------------------------------

  /** Runs another command with the same output. Returns its exit code. */
  call(command: string, args: readonly string[] = []): Promise<number> {
    const { kernel, output, prompter } = this.#ctx
    return kernel.run([command, ...args], {
      stdout: output.stdout,
      stderr: output.stderr,
      prompter,
    })
  }

  /** Runs another command and discards its output. Returns its exit code. */
  callSilently(command: string, args: readonly string[] = []): Promise<number> {
    const { kernel, prompter } = this.#ctx
    return kernel.run([command, ...args], { stdout: nullStream(), stderr: nullStream(), prompter })
  }
}

/** Hands a command its context. Used by the kernel only. */
export function bindCommand(command: Command, context: CommandContext): void {
  bind(command, context)
}

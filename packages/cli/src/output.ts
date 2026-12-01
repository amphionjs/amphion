import { Writable } from 'node:stream'
import { stripVTControlCharacters, styleText } from 'node:util'

/** A style `util.styleText` understands, such as `'green'` or `['bold', 'red']`. */
export type Style = Parameters<typeof styleText>[0]

/** Where a command writes, and how. */
export interface OutputOptions {
  stdout: Writable
  stderr: Writable
  /** Print nothing except errors. */
  quiet?: boolean
  /** `--json`: stdout carries only the JSON document; messages go to stderr. */
  json?: boolean
  /** `-v`: show more detail. */
  verbose?: boolean
  /** Terminal width for tables and dotted lines. Default: the stream's columns, or 100. */
  columns?: number
}

/**
 * Console output with Laravel's names (`info`, `comment`, `warn`, `error`, `table`). Colours come
 * from `util.styleText`, which leaves them out when the stream is not a terminal and honours
 * `NO_COLOR` and `FORCE_COLOR`.
 */
export class Output {
  readonly stdout: Writable
  readonly stderr: Writable
  readonly quiet: boolean
  readonly json: boolean
  readonly verbose: boolean

  readonly #columns: number | undefined

  constructor(options: OutputOptions) {
    this.stdout = options.stdout
    this.stderr = options.stderr
    this.quiet = options.quiet ?? false
    this.json = options.json ?? false
    this.verbose = options.verbose ?? false
    this.#columns = options.columns
  }

  /** The terminal width. */
  get columns(): number {
    return this.#columns ?? (this.stdout as { columns?: number }).columns ?? 100
  }

  /** Styles text for stdout (no colour when stdout is not a terminal). */
  style(format: Style, text: string): string {
    return styleText(format, text, { stream: this.stdout })
  }

  /** Writes a line. In JSON mode, messages go to stderr so stdout stays parseable. */
  line(text = '', format?: Style): void {
    if (this.quiet) return
    const stream = this.json ? this.stderr : this.stdout
    const styled = format === undefined ? text : styleText(format, text, { stream })
    stream.write(`${styled}\n`)
  }

  /** A green line, for success and information. */
  info(text: string): void {
    this.line(text, 'green')
  }

  /** A yellow line, for side notes. */
  comment(text: string): void {
    this.line(text, 'yellow')
  }

  /** A warning, on stderr. */
  warn(text: string): void {
    if (this.quiet) return
    this.stderr.write(`${styleText('yellow', text, { stream: this.stderr })}\n`)
  }

  /** An error, on stderr. Printed even with `--quiet`. */
  error(text: string): void {
    this.stderr.write(`${styleText('red', text, { stream: this.stderr })}\n`)
  }

  /** Empty lines. */
  newLine(count = 1): void {
    for (let index = 0; index < count; index++) this.line()
  }

  /** Prints a value as JSON on stdout. Printed even with `--quiet`, since scripts read it. */
  writeJson(value: unknown): void {
    this.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
  }

  /**
   * A table with borders, like Laravel's `$this->table()`:
   *
   * ```text
   * +------+-----+
   * | Name | Age |
   * +------+-----+
   * | Ann  | 31  |
   * +------+-----+
   * ```
   */
  table(headers: readonly string[], rows: readonly (readonly unknown[])[]): void {
    if (this.quiet) return
    const cells = rows.map((row) => headers.map((_, index) => cellText(row[index])))
    const widths = headers.map((header, index) =>
      Math.max(width(header), ...cells.map((row) => width(row[index] ?? ''))),
    )
    const border = `+${widths.map((size) => '-'.repeat(size + 2)).join('+')}+`
    const render = (row: readonly string[], format?: Style) =>
      `| ${row
        .map((cell, index) => {
          const padded = cell + ' '.repeat((widths[index] ?? 0) - width(cell))
          return format === undefined ? padded : this.style(format, padded)
        })
        .join(' | ')} |`
    this.line(border)
    this.line(render(headers, 'green'))
    this.line(border)
    for (const row of cells) this.line(render(row))
    this.line(border)
  }

  /**
   * A line padded with dots to the terminal width, as Laravel prints `route:list` and `about`:
   * `  Environment ............................ local`
   */
  twoColumn(left: string, right: string): void {
    const space = this.columns - width(left) - width(right) - 4
    const dots = space > 0 ? ` ${this.style('gray', '.'.repeat(space))} ` : ' '
    this.line(`  ${left}${dots}${right}`)
  }

  /** A progress bar that redraws in a terminal and prints once at the end otherwise. */
  progress(total: number): ProgressBar {
    return new ProgressBar(this, total)
  }
}

/** Returned by `this.progress(total)`. */
export class ProgressBar {
  readonly total: number
  #current = 0
  readonly #output: Output
  readonly #tty: boolean

  constructor(output: Output, total: number) {
    this.#output = output
    this.total = total
    this.#tty =
      !output.quiet && !output.json && (output.stdout as { isTTY?: boolean }).isTTY === true
  }

  /** How many steps are done. */
  get current(): number {
    return this.#current
  }

  /** Moves the bar forward. */
  advance(steps = 1): void {
    this.#current = Math.min(this.total, this.#current + steps)
    if (this.#tty) this.#output.stdout.write(`\r${this.#render()}`)
  }

  /** Completes the bar and ends its line. */
  finish(): void {
    this.#current = this.total
    if (this.#tty) this.#output.stdout.write(`\r${this.#render()}\n`)
    else this.#output.line(this.#render())
  }

  #render(): string {
    const size = 28
    const ratio = this.total === 0 ? 1 : this.#current / this.total
    const filled = Math.round(size * ratio)
    const bar = '▓'.repeat(filled) + '░'.repeat(size - filled)
    return ` ${this.#current}/${this.total} [${bar}] ${Math.round(ratio * 100)}%`
  }
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** The printed width of a string, ignoring colour codes. */
export function width(text: string): number {
  return stripVTControlCharacters(text).length
}

/** A stream that drops everything, for `callSilently()`. */
export function nullStream(): Writable {
  return new Writable({ write: (_chunk, _encoding, callback) => callback() })
}

import type { Readable, Writable } from 'node:stream'
import { NonInteractivePromptException, PromptCancelledException } from './errors.ts'

/** Options for {@link Prompter.ask}. */
export interface AskOptions {
  /** Returned when the user just presses Enter, and when nobody can answer. */
  default?: string
  /** Grey text shown while the field is empty. */
  placeholder?: string
  /** Returns an error message to show, or undefined to accept the answer. */
  validate?: (value: string) => string | undefined
}

/**
 * Asks the user questions. Commands use it through `this.ask()`, `this.secret()`,
 * `this.confirm()` and `this.choice()`; tests swap in a {@link FakePrompter}.
 */
export interface Prompter {
  ask(question: string, options?: AskOptions): Promise<string>
  secret(question: string): Promise<string>
  confirm(question: string, defaultValue?: boolean): Promise<boolean>
  choice<T extends string>(question: string, choices: readonly T[], defaultValue?: T): Promise<T>
}

/** Where the interactive prompts read and write. */
export interface ClackPrompterOptions {
  input?: Readable
  output?: Writable
}

/**
 * Interactive prompts drawn by @clack/prompts, loaded only when the first question is asked so
 * commands that never ask stay fast.
 */
export class ClackPrompter implements Prompter {
  readonly #io: ClackPrompterOptions

  constructor(options: ClackPrompterOptions = {}) {
    this.#io = options
  }

  async ask(question: string, options: AskOptions = {}): Promise<string> {
    const clack = await import('@clack/prompts')
    const { validate } = options
    const answer = await clack.text({
      ...this.#io,
      message: question,
      ...(options.placeholder === undefined ? {} : { placeholder: options.placeholder }),
      ...(options.default === undefined ? {} : { defaultValue: options.default }),
      ...(validate === undefined ? {} : { validate: (value) => validate(value ?? '') }),
    })
    return cancelled(clack.isCancel(answer), answer)
  }

  async secret(question: string): Promise<string> {
    const clack = await import('@clack/prompts')
    const answer = await clack.password({ ...this.#io, message: question })
    return cancelled(clack.isCancel(answer), answer)
  }

  async confirm(question: string, defaultValue = false): Promise<boolean> {
    const clack = await import('@clack/prompts')
    const answer = await clack.confirm({
      ...this.#io,
      message: question,
      initialValue: defaultValue,
    })
    return cancelled(clack.isCancel(answer), answer)
  }

  async choice<T extends string>(
    question: string,
    choices: readonly T[],
    defaultValue?: T,
  ): Promise<T> {
    const clack = await import('@clack/prompts')
    const answer = await clack.select<string>({
      ...this.#io,
      message: question,
      options: choices.map((value) => ({ value, label: value })),
      ...(defaultValue === undefined ? {} : { initialValue: defaultValue }),
    })
    return cancelled(clack.isCancel(answer), answer) as T
  }
}

function cancelled<T>(isCancel: boolean, answer: T): Exclude<T, symbol> {
  if (isCancel || typeof answer === 'symbol') {
    throw new PromptCancelledException('Cancelled.')
  }
  return answer as Exclude<T, symbol>
}

/**
 * Used when nobody can answer: no terminal, or `--no-interaction`. Each prompt returns its
 * default; a prompt without one fails with `E_PROMPT_NON_INTERACTIVE`.
 */
export class NonInteractivePrompter implements Prompter {
  async ask(question: string, options: AskOptions = {}): Promise<string> {
    if (options.default !== undefined) return options.default
    throw unanswerable(question)
  }

  async secret(question: string): Promise<string> {
    throw unanswerable(question)
  }

  async confirm(_question: string, defaultValue = false): Promise<boolean> {
    return defaultValue
  }

  async choice<T extends string>(
    question: string,
    _choices: readonly T[],
    defaultValue?: T,
  ): Promise<T> {
    if (defaultValue !== undefined) return defaultValue
    throw unanswerable(question)
  }
}

function unanswerable(question: string): NonInteractivePromptException {
  return new NonInteractivePromptException(`Cannot ask "${question}" without a terminal.`)
}

/** An answer for {@link FakePrompter}. */
export type FakeAnswer = string | boolean

/**
 * Answers prompts from a list, for tests (Laravel's `expectsQuestion()`):
 *
 * ```ts
 * const prompter = new FakePrompter({ 'Replace the existing key?': true })
 * await Lyre.call(app, 'key:generate', { prompter })
 * expect(prompter.asked).toEqual(['Replace the existing key?'])
 * ```
 *
 * A question with no answer fails the test, so unexpected prompts are noticed.
 */
export class FakePrompter implements Prompter {
  /** Every question asked, in order. */
  readonly asked: string[] = []
  readonly #answers: Map<string, FakeAnswer>

  constructor(answers: Record<string, FakeAnswer> = {}) {
    this.#answers = new Map(Object.entries(answers))
  }

  async ask(question: string): Promise<string> {
    return String(this.#answer(question))
  }

  async secret(question: string): Promise<string> {
    return String(this.#answer(question))
  }

  async confirm(question: string): Promise<boolean> {
    const answer = this.#answer(question)
    return answer === true || answer === 'yes' || answer === 'y'
  }

  async choice<T extends string>(question: string, choices: readonly T[]): Promise<T> {
    const answer = String(this.#answer(question))
    if (!choices.includes(answer as T)) {
      throw new Error(`FakePrompter: "${answer}" is not one of the choices for "${question}".`)
    }
    return answer as T
  }

  #answer(question: string): FakeAnswer {
    this.asked.push(question)
    const answer = this.#answers.get(question)
    if (answer === undefined) {
      throw new Error(`FakePrompter: no answer for the question "${question}".`)
    }
    return answer
  }
}

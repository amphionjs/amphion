/**
 * Validation messages by field, as flashed by a failed validation, like Laravel's `MessageBag`
 * (the `$errors` of a Blade view).
 *
 * ```ts
 * const errors = ctx.session.errors()
 * if (errors.has('email')) console.log(errors.first('email'))
 * ```
 */
export class MessageBag {
  readonly #messages: Readonly<Record<string, readonly string[]>>

  constructor(messages: Readonly<Record<string, readonly string[]>> = {}) {
    this.#messages = messages
  }

  /** True when the field (or any of the fields) has a message. */
  has(...fields: string[]): boolean {
    return fields.some((field) => (this.#messages[field]?.length ?? 0) > 0)
  }

  /** The first message of a field, or of the whole bag. */
  first(field?: string): string | undefined {
    if (field !== undefined) return this.#messages[field]?.[0]
    return this.all()[0]
  }

  /** The messages of a field. */
  get(field: string): string[] {
    return [...(this.#messages[field] ?? [])]
  }

  /** Every message, in field order. */
  all(): string[] {
    return Object.values(this.#messages).flat()
  }

  /** True when there is at least one message. */
  any(): boolean {
    return this.count() > 0
  }

  /** True when there are no messages. */
  isEmpty(): boolean {
    return this.count() === 0
  }

  /** The number of messages. */
  count(): number {
    return this.all().length
  }

  /** The messages by field. */
  messages(): Record<string, string[]> {
    return Object.fromEntries(Object.entries(this.#messages).map(([key, list]) => [key, [...list]]))
  }

  toJSON(): Record<string, string[]> {
    return this.messages()
  }
}

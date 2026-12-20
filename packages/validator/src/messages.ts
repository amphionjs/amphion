import { Application } from '@amphion/core'

/**
 * Laravel's English validation messages (`lang/en/validation.php`), under the same keys.
 * Size rules have one message per kind of value: `min.string`, `min.numeric`, `min.array`,
 * `min.file`. Placeholders use braces (`{attribute}`, `{max}`), the ICU form the translator
 * reads, instead of Laravel's `:attribute`.
 */
export const VALIDATION_MESSAGES: Readonly<Record<string, string>> = {
  accepted: 'The {attribute} field must be accepted.',
  after: 'The {attribute} field must be a date after {date}.',
  after_or_equal: 'The {attribute} field must be a date after or equal to {date}.',
  alpha: 'The {attribute} field must only contain letters.',
  alpha_dash: 'The {attribute} field must only contain letters, numbers, dashes, and underscores.',
  alpha_num: 'The {attribute} field must only contain letters and numbers.',
  any_of: 'The {attribute} field is invalid.',
  array: 'The {attribute} field must be an array.',
  before: 'The {attribute} field must be a date before {date}.',
  before_or_equal: 'The {attribute} field must be a date before or equal to {date}.',
  'between.array': 'The {attribute} field must have between {min} and {max} items.',
  'between.file': 'The {attribute} field must be between {min} and {max} kilobytes.',
  'between.numeric': 'The {attribute} field must be between {min} and {max}.',
  'between.string': 'The {attribute} field must be between {min} and {max} characters.',
  boolean: 'The {attribute} field must be true or false.',
  confirmed: 'The {attribute} field confirmation does not match.',
  date: 'The {attribute} field must be a valid date.',
  decimal: 'The {attribute} field must have {decimal} decimal places.',
  declined: 'The {attribute} field must be declined.',
  different: 'The {attribute} field and {other} must be different.',
  digits: 'The {attribute} field must be {digits} digits.',
  digits_between: 'The {attribute} field must be between {min} and {max} digits.',
  dimensions: 'The {attribute} field has invalid image dimensions.',
  distinct: 'The {attribute} field has a duplicate value.',
  email: 'The {attribute} field must be a valid email address.',
  ends_with: 'The {attribute} field must end with one of the following: {values}.',
  enum: 'The selected {attribute} is invalid.',
  exists: 'The selected {attribute} is invalid.',
  extensions: 'The {attribute} field must have one of the following extensions: {values}.',
  file: 'The {attribute} field must be a file.',
  'gt.array': 'The {attribute} field must have more than {value} items.',
  'gt.file': 'The {attribute} field must be greater than {value} kilobytes.',
  'gt.numeric': 'The {attribute} field must be greater than {value}.',
  'gt.string': 'The {attribute} field must be greater than {value} characters.',
  'gte.array': 'The {attribute} field must have {value} items or more.',
  'gte.file': 'The {attribute} field must be greater than or equal to {value} kilobytes.',
  'gte.numeric': 'The {attribute} field must be greater than or equal to {value}.',
  'gte.string': 'The {attribute} field must be greater than or equal to {value} characters.',
  hex_color: 'The {attribute} field must be a valid hexadecimal color.',
  image: 'The {attribute} field must be an image.',
  in: 'The selected {attribute} is invalid.',
  integer: 'The {attribute} field must be an integer.',
  ip: 'The {attribute} field must be a valid IP address.',
  ipv4: 'The {attribute} field must be a valid IPv4 address.',
  ipv6: 'The {attribute} field must be a valid IPv6 address.',
  json: 'The {attribute} field must be a valid JSON string.',
  lowercase: 'The {attribute} field must be lowercase.',
  'lt.array': 'The {attribute} field must have less than {value} items.',
  'lt.file': 'The {attribute} field must be less than {value} kilobytes.',
  'lt.numeric': 'The {attribute} field must be less than {value}.',
  'lt.string': 'The {attribute} field must be less than {value} characters.',
  'lte.array': 'The {attribute} field must not have more than {value} items.',
  'lte.file': 'The {attribute} field must be less than or equal to {value} kilobytes.',
  'lte.numeric': 'The {attribute} field must be less than or equal to {value}.',
  'lte.string': 'The {attribute} field must be less than or equal to {value} characters.',
  'max.array': 'The {attribute} field must not have more than {max} items.',
  'max.file': 'The {attribute} field must not be greater than {max} kilobytes.',
  'max.numeric': 'The {attribute} field must not be greater than {max}.',
  'max.string': 'The {attribute} field must not be greater than {max} characters.',
  mimes: 'The {attribute} field must be a file of type: {values}.',
  mimetypes: 'The {attribute} field must be a file of type: {values}.',
  'min.array': 'The {attribute} field must have at least {min} items.',
  'min.file': 'The {attribute} field must be at least {min} kilobytes.',
  'min.numeric': 'The {attribute} field must be at least {min}.',
  'min.string': 'The {attribute} field must be at least {min} characters.',
  multiple_of: 'The {attribute} field must be a multiple of {value}.',
  not_in: 'The selected {attribute} is invalid.',
  not_regex: 'The {attribute} field format is invalid.',
  numeric: 'The {attribute} field must be a number.',
  object: 'The {attribute} field must be an object.',
  prohibited: 'The {attribute} field is prohibited.',
  prohibited_if: 'The {attribute} field is prohibited when {other} is {value}.',
  prohibited_unless: 'The {attribute} field is prohibited unless {other} is in {values}.',
  regex: 'The {attribute} field format is invalid.',
  required: 'The {attribute} field is required.',
  required_if: 'The {attribute} field is required when {other} is {value}.',
  required_unless: 'The {attribute} field is required unless {other} is in {values}.',
  required_with: 'The {attribute} field is required when {values} is present.',
  required_without: 'The {attribute} field is required when {values} is not present.',
  same: 'The {attribute} field must match {other}.',
  'size.array': 'The {attribute} field must contain {size} items.',
  'size.file': 'The {attribute} field must be {size} kilobytes.',
  'size.numeric': 'The {attribute} field must be {size}.',
  'size.string': 'The {attribute} field must be {size} characters.',
  starts_with: 'The {attribute} field must start with one of the following: {values}.',
  string: 'The {attribute} field must be a string.',
  ulid: 'The {attribute} field must be a valid ULID.',
  unique: 'The {attribute} has already been taken.',
  uppercase: 'The {attribute} field must be uppercase.',
  url: 'The {attribute} field must be a valid URL.',
  uuid: 'The {attribute} field must be a valid UUID.',
}

/**
 * The translator's container key. `@amphion/translation` binds it; in apps without it, the
 * English messages above are used.
 */
export const TRANSLATOR_KEY: unique symbol = Symbol.for('amphion.translation.translator')

/**
 * What the validator needs from a translator: a translated message for a key, or `undefined`
 * when it has none.
 */
export interface ValidationTranslator {
  translate(key: string, params: Readonly<Record<string, unknown>>): string | undefined
}

/** Custom messages and field names for one validation. */
export interface ValidationMessages {
  /**
   * Messages by rule (`required`), by field and rule (`email.required`), or with `*` for list
   * items (`items.*.name.required`). `{attribute}` and the rule's values (`{max}`) are replaced.
   */
  messages?: Record<string, string>
  /** Readable field names: `{ published_at: 'publish date' }`, also with `*`. */
  attributes?: Record<string, string>
}

/** Turns rule failures into messages, for one validation run. */
export class MessageResolver {
  readonly #messages: Record<string, string>
  readonly #attributes: Record<string, string>
  readonly #translator: ValidationTranslator | undefined

  constructor(options: ValidationMessages = {}) {
    this.#messages = options.messages ?? {}
    this.#attributes = options.attributes ?? {}
    this.#translator = currentTranslator()
  }

  /** The readable name of a field, like Laravel's `getDisplayableAttribute()`. */
  attribute(path: string): string {
    const wildcard = toWildcard(path)
    const custom = this.#attributes[path] ?? this.#attributes[wildcard]
    if (custom !== undefined) return custom
    const translated =
      this.#translator?.translate(`validation.attributes.${path}`, {}) ??
      (wildcard === path
        ? undefined
        : this.#translator?.translate(`validation.attributes.${wildcard}`, {}))
    return translated ?? path.replaceAll('_', ' ')
  }

  /**
   * The message for a failed rule. `rule` is Laravel's rule name (`min`), `key` the message key
   * (`min.string` for size rules, otherwise the rule name).
   */
  message(
    path: string,
    rule: string,
    key: string,
    params: Readonly<Record<string, unknown>>,
  ): string {
    const values = { attribute: this.attribute(path), ...params }
    const wildcard = toWildcard(path)
    const custom =
      this.#messages[`${path}.${rule}`] ??
      this.#messages[`${wildcard}.${rule}`] ??
      this.#messages[rule]
    if (custom !== undefined) return format(custom, values)
    const translated =
      this.#translator?.translate(`validation.custom.${path}.${rule}`, values) ??
      this.#translator?.translate(`validation.${key}`, values)
    if (translated !== undefined) return translated
    return format(VALIDATION_MESSAGES[key] ?? VALIDATION_MESSAGES.any_of ?? '', values)
  }

  /** A message from a custom rule: `{attribute}` and the given values are replaced. */
  custom(path: string, message: string, params: Readonly<Record<string, unknown>> = {}): string {
    return format(message, { attribute: this.attribute(path), ...params })
  }
}

/** The app's translator, when `@amphion/translation` is installed. */
export function currentTranslator(): ValidationTranslator | undefined {
  const app = Application.getInstance()
  if (!app?.bound(TRANSLATOR_KEY)) return undefined
  return app.make(TRANSLATOR_KEY) as ValidationTranslator
}

/** `items.0.name` → `items.*.name`. */
function toWildcard(path: string): string {
  return /\d/.test(path) ? path.replace(/(^|\.)\d+(?=\.|$)/g, '$1*') : path
}

/** Replaces `{name}` placeholders. Lists are joined with commas. */
export function format(message: string, values: Readonly<Record<string, unknown>>): string {
  return message.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (!Object.hasOwn(values, name)) return match
    const value = values[name]
    return Array.isArray(value) ? value.map(String).join(', ') : String(value)
  })
}

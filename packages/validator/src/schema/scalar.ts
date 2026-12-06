import { isIP } from 'node:net'
import { type ExistsOptions, existsStep, type UniqueOptions, uniqueStep } from '../presence.ts'
import { type FieldMeta, INVALID, looseEqual, type Run, Schema } from './base.ts'

/** Laravel's text length: characters, not UTF-16 units (`mb_strlen`). */
function length(text: string): number {
  let count = 0
  for (const _ of text) count++
  return count
}

/** A copy of a pattern without the `g` and `y` flags, whose `lastIndex` would leak between runs. */
function stable(pattern: RegExp): RegExp {
  const flags = pattern.flags.replace(/[gy]/g, '')
  return flags === pattern.flags ? pattern : new RegExp(pattern.source, flags)
}

function options(columnOrOptions: string | UniqueOptions | undefined): UniqueOptions {
  return typeof columnOrOptions === 'string' ? { column: columnOrOptions } : (columnOrOptions ?? {})
}

// The WHATWG pattern for a valid email address (what `<input type="email">` accepts).
const EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const NUMERIC = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/i
const INTEGER = /^\s*[+-]?\d+\s*$/

/**
 * Text (`v.string()`, Laravel's `string`). Sizes count characters. Text is not trimmed here:
 * Amphion's input clean-up trims form and JSON input already (and turns `''` into `null`).
 */
export class StringSchema<O = string, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'string'
  protected readonly typeRule: string = 'string'

  protected override get sizeKind(): string {
    return 'string'
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return typeof value === 'string' ? value : INVALID
  }

  /** At least `min` characters. */
  min(min: number): this {
    return this.sizeCheck('min', (value: string) => length(value) >= min, { min })
  }

  /** At most `max` characters. */
  max(max: number): this {
    return this.sizeCheck('max', (value: string) => length(value) <= max, { max })
  }

  /** Between `min` and `max` characters. */
  between(min: number, max: number): this {
    return this.sizeCheck(
      'between',
      (value: string) => length(value) >= min && length(value) <= max,
      { min, max },
    )
  }

  /** Exactly `size` characters. */
  size(size: number): this {
    return this.sizeCheck('size', (value: string) => length(value) === size, { size })
  }

  /** A valid email address (the pattern browsers use for `type="email"`). */
  email(): this {
    return this.check('email', (value: string) => value.length <= 254 && EMAIL.test(value))
  }

  /** An absolute URL; `http` and `https` unless other protocols are given (`'ftp'`). */
  url(...protocols: string[]): this {
    const allowed = (protocols.length > 0 ? protocols : ['http', 'https']).map(
      (protocol) => `${protocol.replace(/:$/, '').toLowerCase()}:`,
    )
    return this.check('url', (value: string) => {
      if (!URL.canParse(value)) return false
      const url = new URL(value)
      return allowed.includes(url.protocol) && (url.host !== '' || !url.protocol.startsWith('http'))
    })
  }

  /** A UUID (any version). */
  uuid(): this {
    return this.check('uuid', (value: string) => UUID.test(value))
  }

  /** A ULID. */
  ulid(): this {
    return this.check('ulid', (value: string) => ULID.test(value))
  }

  /** Letters only (Unicode letters and marks). */
  alpha(): this {
    return this.check('alpha', (value: string) => /^[\p{L}\p{M}]+$/u.test(value))
  }

  /** Letters and numbers only. */
  alphaNum(): this {
    return this.check('alpha_num', (value: string) => /^[\p{L}\p{M}\p{N}]+$/u.test(value))
  }

  /** Letters, numbers, dashes and underscores only. */
  alphaDash(): this {
    return this.check('alpha_dash', (value: string) => /^[\p{L}\p{M}\p{N}_-]+$/u.test(value))
  }

  /** Must match the pattern. */
  regex(pattern: RegExp): this {
    const re = stable(pattern)
    return this.check('regex', (value: string) => re.test(value))
  }

  /** Must not match the pattern. */
  notRegex(pattern: RegExp): this {
    const re = stable(pattern)
    return this.check('not_regex', (value: string) => !re.test(value))
  }

  /** Must start with one of the values. */
  startsWith(...values: string[]): this {
    return this.check('starts_with', (value: string) => values.some((v) => value.startsWith(v)), {
      values,
    })
  }

  /** Must end with one of the values. */
  endsWith(...values: string[]): this {
    return this.check('ends_with', (value: string) => values.some((v) => value.endsWith(v)), {
      values,
    })
  }

  /** Must be all lower case. */
  lowercase(): this {
    return this.check('lowercase', (value: string) => value === value.toLowerCase())
  }

  /** Must be all upper case. */
  uppercase(): this {
    return this.check('uppercase', (value: string) => value === value.toUpperCase())
  }

  /** An IPv4 or IPv6 address. */
  ip(): this {
    return this.check('ip', (value: string) => isIP(value) !== 0)
  }

  /** An IPv4 address. */
  ipv4(): this {
    return this.check('ipv4', (value: string) => isIP(value) === 4)
  }

  /** An IPv6 address. */
  ipv6(): this {
    return this.check('ipv6', (value: string) => isIP(value) === 6)
  }

  /** Valid JSON text. */
  json(): this {
    return this.check('json', (value: string) => {
      try {
        JSON.parse(value)
        return true
      } catch {
        return false
      }
    })
  }

  /** A hexadecimal colour: `#fff`, `#ffff`, `#ffffff` or `#ffffffff`. */
  hexColor(): this {
    return this.check('hex_color', (value: string) => HEX_COLOR.test(value))
  }

  /** Exactly `digits` digits (`'0123'` for a postcode). */
  digits(digits: number): this {
    return this.check('digits', (value: string) => /^\d+$/.test(value) && value.length === digits, {
      digits,
    })
  }

  /** Between `min` and `max` digits. */
  digitsBetween(min: number, max: number): this {
    return this.check(
      'digits_between',
      (value: string) => /^\d+$/.test(value) && value.length >= min && value.length <= max,
      { min, max },
    )
  }

  /** Trims whitespace before the next rules. */
  trim(): this {
    return this['~step']({ type: 'map', fn: (value: string) => value.trim() })
  }

  /** Lower-cases the text before the next rules. */
  toLowerCase(): this {
    return this['~step']({ type: 'map', fn: (value: string) => value.toLowerCase() })
  }

  /** Upper-cases the text before the next rules. */
  toUpperCase(): this {
    return this['~step']({ type: 'map', fn: (value: string) => value.toUpperCase() })
  }

  /**
   * No row of `table` may have this value (Laravel's `unique`). The column is the field's name
   * unless given. Runs after the other rules pass.
   *
   * ```ts
   * v.string().email().unique('users', { ignore: user.id })
   * ```
   */
  unique(table: string, columnOrOptions?: string | UniqueOptions): this {
    return this['~step'](uniqueStep(table, options(columnOrOptions)))
  }

  /** A row of `table` must have this value (Laravel's `exists`). */
  exists(table: string, columnOrOptions?: string | ExistsOptions): this {
    return this['~step'](existsStep(table, options(columnOrOptions)))
  }
}

/**
 * A number (`v.number()`, Laravel's `numeric`) or a whole number (`v.integer()`). Form text such
 * as `'42'` becomes a number. Sizes compare the value.
 */
export class NumberSchema<O = number, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'number'
  /** True for `v.integer()`. */
  readonly integer: boolean

  constructor(integer = false) {
    super()
    this.integer = integer
  }

  protected get typeRule(): string {
    return this.integer ? 'integer' : 'numeric'
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    let number: number
    if (typeof value === 'number') number = value
    else if (typeof value === 'string' && (this.integer ? INTEGER : NUMERIC).test(value)) {
      number = Number(value)
    } else return INVALID
    if (!Number.isFinite(number)) return INVALID
    if (this.integer && !Number.isSafeInteger(number)) return INVALID
    return number
  }

  /** At least `min`. */
  min(min: number): this {
    return this.sizeCheck('min', (value: number) => value >= min, { min })
  }

  /** At most `max`. */
  max(max: number): this {
    return this.sizeCheck('max', (value: number) => value <= max, { max })
  }

  /** Between `min` and `max`. */
  between(min: number, max: number): this {
    return this.sizeCheck('between', (value: number) => value >= min && value <= max, { min, max })
  }

  /** Exactly `size`. */
  size(size: number): this {
    return this.sizeCheck('size', (value: number) => value === size, { size })
  }

  /** Greater than a number, or than another field (a dot path). */
  gt(other: number | string): this {
    return compare(this, 'gt', other, (a, b) => a > b)
  }

  /** Greater than or equal to a number, or to another field. */
  gte(other: number | string): this {
    return compare(this, 'gte', other, (a, b) => a >= b)
  }

  /** Less than a number, or than another field. */
  lt(other: number | string): this {
    return compare(this, 'lt', other, (a, b) => a < b)
  }

  /** Less than or equal to a number, or to another field. */
  lte(other: number | string): this {
    return compare(this, 'lte', other, (a, b) => a <= b)
  }

  /** A multiple of `value`. */
  multipleOf(value: number): this {
    return this.check(
      'multiple_of',
      (n: number) => {
        const ratio = n / value
        return Math.abs(ratio - Math.round(ratio)) < 1e-9
      },
      { value },
    )
  }

  /** `min` decimal places, or between `min` and `max`. */
  decimal(min: number, max: number = min): this {
    return this.check(
      'decimal',
      (n: number, meta: FieldMeta, run: Run) => {
        // Laravel counts the places as sent: '10.50' has two, though the number is 10.5.
        const sent = meta.path === '' ? run.data : run.lookup(meta.path)
        const text = typeof sent === 'string' && !/e/i.test(sent) ? sent.trim() : String(n)
        const places = (text.split('.')[1] ?? '').length
        return places >= min && places <= max
      },
      { decimal: min === max ? String(min) : `${min}-${max}` },
    )
  }

  /** A whole number with exactly `digits` digits. */
  digits(digits: number): this {
    return this.check(
      'digits',
      (n: number) => Number.isInteger(n) && String(Math.abs(n)).length === digits,
      { digits },
    )
  }

  /** A whole number with between `min` and `max` digits. */
  digitsBetween(min: number, max: number): this {
    return this.check(
      'digits_between',
      (n: number) => {
        const count = String(Math.abs(n)).length
        return Number.isInteger(n) && count >= min && count <= max
      },
      { min, max },
    )
  }

  /** No row of `table` may have this value (Laravel's `unique`). */
  unique(table: string, columnOrOptions?: string | UniqueOptions): this {
    return this['~step'](uniqueStep(table, options(columnOrOptions)))
  }

  /** A row of `table` must have this value (Laravel's `exists`): `v.integer().exists('users', 'id')`. */
  exists(table: string, columnOrOptions?: string | ExistsOptions): this {
    return this['~step'](existsStep(table, options(columnOrOptions)))
  }
}

const TRUE_VALUES = new Set<unknown>([true, 1, '1', 'true', 'on', 'yes'])
const FALSE_VALUES = new Set<unknown>([false, 0, '0', 'false', 'off', 'no'])

/**
 * `true` or `false` (`v.boolean()`). Form values `'1'`, `'on'`, `'yes'`, `'true'` and their
 * opposites become booleans. Laravel's `boolean` rule takes only `1`, `0`, `true` and `false`;
 * Amphion also takes what checkboxes send (`on`), since the output is a real boolean.
 */
export class BooleanSchema<O = boolean, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'boolean'
  protected readonly typeRule: string = 'boolean'

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    const key = typeof value === 'string' ? value.toLowerCase() : value
    if (TRUE_VALUES.has(key)) return true
    if (FALSE_VALUES.has(key)) return false
    return INVALID
  }

  /** Must be true ("I accept the terms"), like Laravel's `accepted`. */
  accepted(): this {
    return this.check('accepted', (value: boolean) => value === true)
  }

  /** Must be false, like Laravel's `declined`. */
  declined(): this {
    return this.check('declined', (value: boolean) => value === false)
  }
}

/**
 * One of a fixed list of values (`v.enum(['draft', 'published'])`, Laravel's `Rule::enum`). Form
 * text matches numbers (`'1'` is `1`), and the output is the listed value.
 */
export class EnumSchema<O = unknown, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'enum'
  protected readonly typeRule: string = 'enum'
  /** The allowed values. */
  readonly values: readonly unknown[]

  constructor(values: readonly unknown[]) {
    super()
    this.values = values
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    for (const allowed of this.values) if (looseEqual(allowed, value)) return allowed
    return INVALID
  }
}

function compare<S extends NumberSchema<unknown, boolean>>(
  schema: S,
  rule: string,
  other: number | string,
  test: (a: number, b: number) => boolean,
): S {
  const target = (run: Run): number | undefined => {
    if (typeof other === 'number') return other
    const raw = run.lookup(other)
    // An empty other field has no value to compare with (Number(null) would be 0).
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      return undefined
    }
    const value = Number(raw)
    return Number.isFinite(value) ? value : undefined
  }
  return schema['~step']({
    type: 'check',
    rule,
    sized: true,
    test: (value: number, _meta: FieldMeta, run: Run) => {
      const b = target(run)
      return b !== undefined && test(value, b)
    },
    params: (_meta, run) => ({ value: target(run) ?? other }),
  })
}

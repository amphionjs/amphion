import { temporalTag } from '../temporal.ts'
import { type FieldMeta, INVALID, type Run, Schema } from './base.ts'

/**
 * A date to compare with: a keyword (`'today'`, `'tomorrow'`, `'yesterday'`, `'now'`), a
 * Temporal value or `Date`, an ISO 8601 text, or another field (a dot path).
 */
export type DateTarget = string | Date | Temporal.PlainDate | Temporal.Instant

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
// A date and a time, with an optional offset: what forms and APIs send (`2026-12-06T09:30`).
const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/i

/** A calendar date as a `Temporal.PlainDate`, from `2026-12-06`, a `Date` or a Temporal value. */
function toPlainDate(value: unknown): Temporal.PlainDate | undefined {
  const tag = temporalTag(value)
  if (tag === 'Temporal.PlainDate') return value as Temporal.PlainDate
  if (tag === 'Temporal.PlainDateTime') return (value as Temporal.PlainDateTime).toPlainDate()
  if (tag === 'Temporal.ZonedDateTime') return (value as Temporal.ZonedDateTime).toPlainDate()
  if (tag === 'Temporal.Instant') {
    return (value as Temporal.Instant).toZonedDateTimeISO('UTC').toPlainDate()
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : toPlainDate(instantOf(value))
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  try {
    if (DATE_ONLY.test(text)) return Temporal.PlainDate.from(text, { overflow: 'reject' })
    if (!DATE_TIME.test(text)) return undefined
    // Checks the time too, so `2026-12-06T99:99` is refused.
    const local = text.replace(' ', 'T').replace(/(Z|[+-]\d{2}:?\d{2})$/i, '')
    return Temporal.PlainDateTime.from(local, { overflow: 'reject' }).toPlainDate()
  } catch {
    return undefined
  }
}

function instantOf(date: Date): Temporal.Instant {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
}

/**
 * A point in time as a `Temporal.Instant`. Text without an offset (`2026-12-06T09:30`, what
 * `<input type="datetime-local">` sends) is read as UTC, the time zone Amphion stores dates in.
 */
function toInstant(value: unknown): Temporal.Instant | undefined {
  const tag = temporalTag(value)
  if (tag === 'Temporal.Instant') return value as Temporal.Instant
  if (tag === 'Temporal.ZonedDateTime') return (value as Temporal.ZonedDateTime).toInstant()
  if (tag === 'Temporal.PlainDate') {
    return Temporal.Instant.from(`${String(value)}T00:00:00Z`)
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : instantOf(value)
  if (typeof value !== 'string') return undefined
  let text = value.trim()
  if (!DATE_ONLY.test(text) && !DATE_TIME.test(text)) return undefined
  text = text.replace(' ', 'T')
  if (DATE_ONLY.test(text)) text += 'T00:00:00'
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) text += 'Z'
  try {
    return Temporal.Instant.from(text)
  } catch {
    return undefined
  }
}

function keywordDate(target: string): Temporal.PlainDate | undefined {
  const today = Temporal.Now.plainDateISO('UTC')
  if (target === 'today' || target === 'now') return today
  if (target === 'tomorrow') return today.add({ days: 1 })
  if (target === 'yesterday') return today.subtract({ days: 1 })
  return undefined
}

function keywordInstant(target: string): Temporal.Instant | undefined {
  if (target === 'now') return Temporal.Now.instant()
  const date = keywordDate(target)
  return date === undefined ? undefined : toInstant(date)
}

interface Comparison<T> {
  /** The value to compare with, or undefined when the target is missing or invalid. */
  resolve(target: DateTarget, run: Run): T | undefined
  compare(a: T, b: T): number
}

const DATE: Comparison<Temporal.PlainDate> = {
  resolve: (target, run) =>
    typeof target === 'string'
      ? (keywordDate(target) ?? toPlainDate(target) ?? toPlainDate(run.lookup(target)))
      : toPlainDate(target),
  compare: (a, b) => Temporal.PlainDate.compare(a, b),
}

const INSTANT: Comparison<Temporal.Instant> = {
  resolve: (target, run) =>
    typeof target === 'string'
      ? (keywordInstant(target) ?? toInstant(target) ?? toInstant(run.lookup(target)))
      : toInstant(target),
  compare: (a, b) => Temporal.Instant.compare(a, b),
}

/** How a target shows in messages: a keyword or date as written, a field by its name. */
function shown(target: DateTarget, run: Run): string {
  if (typeof target !== 'string') return String(target instanceof Date ? instantOf(target) : target)
  if (keywordDate(target) !== undefined || /^\d{4}-\d{2}-\d{2}/.test(target)) return target
  return run.messages.attribute(target)
}

function dateRule<T, S extends Schema<unknown, boolean>>(
  schema: S,
  comparison: Comparison<T>,
  rule: string,
  target: DateTarget,
  accept: (order: number) => boolean,
): S {
  return schema.check(
    rule,
    (value, _meta, run) => {
      const other = comparison.resolve(target, run)
      return other !== undefined && accept(comparison.compare(value as T, other))
    },
    (_meta, run) => ({ date: shown(target, run) }),
  )
}

/** A calendar date (`v.date()`), as a `Temporal.PlainDate`. Accepts `2026-12-06`. */
export class DateSchema<O = Temporal.PlainDate, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'date'
  protected readonly typeRule: string = 'date'

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return toPlainDate(value) ?? INVALID
  }

  /** After the target: `after('today')`, `after('starts_on')`. */
  after(target: DateTarget): this {
    return dateRule(this, DATE, 'after', target, (order) => order > 0)
  }

  /** On or after the target. */
  afterOrEqual(target: DateTarget): this {
    return dateRule(this, DATE, 'after_or_equal', target, (order) => order >= 0)
  }

  /** Before the target. */
  before(target: DateTarget): this {
    return dateRule(this, DATE, 'before', target, (order) => order < 0)
  }

  /** On or before the target. */
  beforeOrEqual(target: DateTarget): this {
    return dateRule(this, DATE, 'before_or_equal', target, (order) => order <= 0)
  }
}

/**
 * A point in time (`v.datetime()`), as a `Temporal.Instant`. Accepts ISO 8601 text; text
 * without an offset is UTC.
 */
export class DateTimeSchema<O = Temporal.Instant, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'datetime'
  protected readonly typeRule: string = 'date'

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return toInstant(value) ?? INVALID
  }

  /** After the target: `after('now')`, `after('starts_at')`. */
  after(target: DateTarget): this {
    return dateRule(this, INSTANT, 'after', target, (order) => order > 0)
  }

  /** At or after the target. */
  afterOrEqual(target: DateTarget): this {
    return dateRule(this, INSTANT, 'after_or_equal', target, (order) => order >= 0)
  }

  /** Before the target. */
  before(target: DateTarget): this {
    return dateRule(this, INSTANT, 'before', target, (order) => order < 0)
  }

  /** At or before the target. */
  beforeOrEqual(target: DateTarget): this {
    return dateRule(this, INSTANT, 'before_or_equal', target, (order) => order <= 0)
  }
}

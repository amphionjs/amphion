// Turning JavaScript values into bindings every driver stores the same way.

const pad = (value: number, length = 2): string => String(value).padStart(length, '0')

/** `2026-12-04 09:30:00`, in UTC: the format Laravel stores dates in. */
export function formatDateTime(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  )
}

interface TemporalLike {
  readonly [Symbol.toStringTag]: string
  toString(): string
}

function temporalTag(value: object): string | undefined {
  const tag = (value as Partial<TemporalLike>)[Symbol.toStringTag]
  return typeof tag === 'string' && tag.startsWith('Temporal.') ? tag : undefined
}

/**
 * A binding as the database should see it:
 * - `Date` and `Temporal.Instant` become `YYYY-MM-DD HH:MM:SS` in UTC;
 * - `Temporal.ZonedDateTime` is converted to UTC first;
 * - other Temporal values (`PlainDate`, `PlainDateTime`, `PlainTime`) use their ISO text;
 * - `undefined` becomes `null`.
 */
export function normalizeValue(value: unknown): unknown {
  if (value === undefined) return null
  if (value === null || typeof value !== 'object') return value
  if (value instanceof Date) return formatDateTime(value)
  const tag = temporalTag(value)
  if (tag === undefined) return value
  if (tag === 'Temporal.Instant' || tag === 'Temporal.ZonedDateTime') {
    const ms = (value as { epochMilliseconds: number }).epochMilliseconds
    return formatDateTime(new Date(ms))
  }
  if (tag === 'Temporal.PlainDateTime') return value.toString().replace('T', ' ').slice(0, 19)
  return value.toString()
}

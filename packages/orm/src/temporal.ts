/// <reference lib="esnext.temporal" preserve="true" />

// Temporal is built into Node 26. On Node 24 the polyfill provides it, loaded only when the
// global is missing, so apps on Node 26 never load it.
if (globalThis.Temporal === undefined) {
  const { Temporal } = await import('temporal-polyfill')
  Object.defineProperty(globalThis, 'Temporal', {
    value: Temporal,
    writable: true,
    configurable: true,
  })
}

function tag(value: object): string | undefined {
  const name = (value as { [Symbol.toStringTag]?: unknown })[Symbol.toStringTag]
  return typeof name === 'string' ? name : undefined
}

/** True for a `Temporal.Instant`, native or polyfilled. */
export function isInstant(value: unknown): value is Temporal.Instant {
  return value !== null && typeof value === 'object' && tag(value) === 'Temporal.Instant'
}

/** True for a `Temporal.PlainDate`. */
export function isPlainDate(value: unknown): value is Temporal.PlainDate {
  return value !== null && typeof value === 'object' && tag(value) === 'Temporal.PlainDate'
}

/** Text from a database (`2026-12-04 09:30:00`, `...+00`) as ISO 8601 with an offset. */
function isoFromDatabase(text: string): string {
  let iso = text.trim().replace(' ', 'T')
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00'
  // PostgreSQL writes `+00` and `+05:30`; Temporal needs `+00:00`.
  iso = iso.replace(/([+-]\d{2})$/, '$1:00')
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(iso)) iso += 'Z'
  return iso
}

/**
 * A point in time as a `Temporal.Instant`, from what a database or an app passes: an Instant,
 * a ZonedDateTime, a `Date`, epoch milliseconds, or text. Text without an offset is UTC, the
 * time zone Amphion stores dates in.
 */
export function toInstant(value: unknown): Temporal.Instant | null {
  if (value === null || value === undefined || value === '') return null
  if (isInstant(value)) return value
  if (typeof value === 'object' && tag(value) === 'Temporal.ZonedDateTime') {
    return (value as Temporal.ZonedDateTime).toInstant()
  }
  if (value instanceof Date) return Temporal.Instant.fromEpochMilliseconds(value.getTime())
  if (typeof value === 'number') return Temporal.Instant.fromEpochMilliseconds(value)
  if (typeof value === 'object' && tag(value) === 'Temporal.PlainDate') {
    return Temporal.Instant.from(`${String(value)}T00:00:00Z`)
  }
  return Temporal.Instant.from(isoFromDatabase(String(value)))
}

/** A calendar date as a `Temporal.PlainDate`. */
export function toPlainDate(value: unknown): Temporal.PlainDate | null {
  if (value === null || value === undefined || value === '') return null
  if (isPlainDate(value)) return value
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return Temporal.PlainDate.from(value.slice(0, 10))
  }
  const instant = toInstant(value)
  return instant === null ? null : instant.toZonedDateTimeISO('UTC').toPlainDate()
}

/** The current time, whole seconds, as stored in timestamp columns. */
export function freshTimestamp(): Temporal.Instant {
  return Temporal.Now.instant().round({ smallestUnit: 'second', roundingMode: 'floor' })
}

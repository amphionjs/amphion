import { InvalidDurationException } from '../exceptions/errors.ts'

const UNITS: Readonly<Record<string, number>> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
}

const GROUP = /(\d+)\s*(ms|s|m|h|d|w)/y

/**
 * Turns a duration into milliseconds. A number is already milliseconds. A string is one or more
 * `<integer><unit>` groups, with units `ms`, `s`, `m`, `h`, `d` and `w`:
 *
 * ```ts
 * parseDuration('7d') // 604800000
 * parseDuration('1h 30m') // 5400000
 * parseDuration(250) // 250
 * ```
 *
 * Used wherever the framework takes an expiry, such as `expiresIn` on signed values and URLs.
 */
export function parseDuration(input: string | number): number {
  if (typeof input === 'number') {
    if (Number.isFinite(input) && input >= 0) return input
    throw invalid(input)
  }
  const text = input.trim()
  if (text === '') throw invalid(input)
  let total = 0
  let index = 0
  while (index < text.length) {
    GROUP.lastIndex = index
    const match = GROUP.exec(text)
    if (!match) throw invalid(input)
    total += Number(match[1]) * (UNITS[match[2] as string] as number)
    index = GROUP.lastIndex
    while (text[index] === ' ') index++
  }
  if (!Number.isSafeInteger(total)) throw invalid(input)
  return total
}

function invalid(input: string | number): InvalidDurationException {
  return new InvalidDurationException(`"${String(input)}" is not a valid duration.`, {
    help: "Use a number of milliseconds or a string such as '30s', '15m', '2h', '7d' or '1h 30m'.",
  })
}

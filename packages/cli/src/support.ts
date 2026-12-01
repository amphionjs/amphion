import { readFileSync } from 'node:fs'

/** The edit distance between two strings (insertions, deletions and substitutions). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      )
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

/** The candidates close to what was typed, closest first: for "did you mean" hints. */
export function suggest(input: string, candidates: Iterable<string>, limit = 3): string[] {
  const needle = input.toLowerCase()
  const scored: [string, number][] = []
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase()
    const distance = levenshtein(needle, lower)
    const close = distance <= Math.max(2, Math.floor(needle.length / 3))
    if (close || (needle.length >= 3 && lower.includes(needle))) {
      scored.push([candidate, distance])
    }
  }
  return scored
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([candidate]) => candidate)
}

let version: string | undefined

/** The installed Amphion version, read from this package's package.json. */
export function frameworkVersion(): string {
  version ??= (
    JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string
    }
  ).version
  return version
}

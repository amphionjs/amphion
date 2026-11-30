import type { ResolvedHttpConfig } from '../config.ts'

type InputOptions = ResolvedHttpConfig['input']

/**
 * Trims strings and turns empty strings into `null`, through nested objects and lists, like
 * Laravel's `TrimStrings` and `ConvertEmptyStringsToNull`. Fields in `dontTrim` (matched by
 * name or by dot path) keep their whitespace, so passwords are never changed.
 */
export function cleanInput(value: unknown, options: InputOptions): unknown {
  if (!options.trimStrings && !options.convertEmptyStringsToNull) return value
  return clean(value, options, '', '')
}

function clean(value: unknown, options: InputOptions, name: string, path: string): unknown {
  if (typeof value === 'string') {
    const trimmed =
      options.trimStrings && !options.dontTrim.includes(name) && !options.dontTrim.includes(path)
        ? value.trim()
        : value
    return options.convertEmptyStringsToNull && trimmed === '' ? null : trimmed
  }
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      clean(item, options, name, path === '' ? String(index) : `${path}.${index}`),
    )
  }
  if (value !== null && typeof value === 'object' && isPlain(value)) {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      result[key] = clean(item, options, key, path === '' ? key : `${path}.${key}`)
    }
    return result
  }
  return value
}

function isPlain(value: object): boolean {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

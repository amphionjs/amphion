/**
 * The English messages ship twice: in the validator and auth (used when @amphion/translation is
 * not installed) and in @amphion/translation's lang/en (published with `lyre lang:publish`).
 * These tests keep the copies equal.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { VALIDATION_MESSAGES } from '../../packages/validator/src/messages.ts'

const lang = join(import.meta.dirname, '..', '..', 'packages', 'translation', 'lang', 'en')

function flatten(value: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const flat: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'object' && item !== null)
      Object.assign(flat, flatten(item as Record<string, unknown>, `${prefix}${key}.`))
    else flat[prefix + key] = item
  }
  return flat
}

function read(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(lang, file), 'utf8')) as Record<string, unknown>
}

describe('English messages', () => {
  it("lang/en/validation.json matches the validator's built-in messages", () => {
    const { custom, attributes, ...messages } = read('validation.json')
    expect(custom).toEqual({})
    expect(attributes).toEqual({})
    expect(flatten(messages)).toEqual(VALIDATION_MESSAGES)
  })

  it("lang/en/passwords.json and pagination.json match auth's and the paginator's", () => {
    const passwords = readFileSync(
      join(import.meta.dirname, '../../packages/auth/src/passwords.ts'),
      'utf8',
    )
    for (const [key, message] of Object.entries(read('passwords.json'))) {
      // Single-quoted in the source, or double-quoted when the message has an apostrophe.
      const quoted = [
        `'passwords.${key}': '${String(message)}'`,
        `'passwords.${key}': ${JSON.stringify(message)}`,
      ]
      expect(
        quoted.some((text) => passwords.includes(text)),
        key,
      ).toBe(true)
    }
    const paginator = readFileSync(
      join(import.meta.dirname, '../../packages/database/src/pagination/paginator.ts'),
      'utf8',
    )
    for (const [key, message] of Object.entries(read('pagination.json'))) {
      expect(paginator).toContain(`label('pagination.${key}', '${String(message)}')`)
    }
  })
})

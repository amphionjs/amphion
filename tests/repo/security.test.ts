/**
 * Security rules that are about code, not behaviour: secrets are compared in constant time
 * (AGENTS.md, security rule 6). The behaviour tests check that a wrong value fails; these check
 * that the comparison cannot leak, through timing, how much of a value was right.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..', '..')

/** The modules that compare secrets, and what they must compare them with. */
const COMPARISONS: Record<string, RegExp> = {
  'packages/encryption/src/message-verifier.ts': /timingSafeEqual/,
  'packages/hash/src/drivers/scrypt.ts': /timingSafeEqual/,
  'packages/session/src/middleware/validate-csrf-token.ts': /timingSafeEqual/,
  'packages/auth/src/providers/orm-user-provider.ts': /timingSafeEqual/,
  'packages/auth/src/models/personal-access-token.ts': /timingSafeEqual/,
  'packages/auth/src/guards/session-guard.ts': /safeEqual\(/,
  'packages/auth/src/passwords.ts': /safeEqual\(/,
  'packages/auth/src/two-factor.ts': /safeEqual\(/,
  'packages/auth/src/verification.ts': /safeEqual\(/,
  'packages/socialite/src/providers.ts': /timingSafeEqual/,
}

/**
 * `token === other`, `expected !== signature`: a value whose name says it is secret, compared
 * with another value (not with a literal, `undefined` or `null`, and not a `typeof` check).
 */
const SECRET = String.raw`[\w.#]*(?:token|signature|secret|recaller|fingerprint)\w*`
const OTHER = String.raw`(?!undefined\b|null\b|true\b|false\b)[A-Za-z_#][\w.#]*`
const PLAIN_COMPARISON = new RegExp(
  String.raw`(?<!typeof\s)\b(?:${SECRET}\s*[!=]==?\s*${OTHER}|${OTHER}\s*[!=]==?\s*${SECRET})(?![\w(])`,
  'i',
)

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sources(path)
    return path.endsWith('.ts') ? [path] : []
  })
}

describe('secrets are compared in constant time', () => {
  it.each(Object.entries(COMPARISONS))('%s', (file, comparison) => {
    expect(readFileSync(join(root, file), 'utf8')).toMatch(comparison)
  })

  it('no framework source compares two secrets with === or !==', () => {
    const offenders: string[] = []
    for (const folder of readdirSync(join(root, 'packages'))) {
      let files: string[]
      try {
        files = sources(join(root, 'packages', folder, 'src'))
      } catch {
        continue
      }
      for (const file of files) {
        readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, index) => {
            if (!line.trim().startsWith('//') && PLAIN_COMPARISON.test(line)) {
              offenders.push(`${relative(root, file)}:${index + 1}: ${line.trim()}`)
            }
          })
      }
    }
    expect(offenders).toEqual([])
  })
})

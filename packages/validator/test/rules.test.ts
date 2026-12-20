/// <reference lib="esnext.temporal" />
import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import {
  type Infer,
  type SchemaLike,
  StringSchema,
  TRANSLATOR_KEY,
  ValidationException,
  type ValidationRule,
  v,
  validate,
} from '../src/index.ts'

/** The error bag of a validation, or `{}` when it passes. */
async function errors(
  schema: SchemaLike,
  data: unknown,
  options?: Parameters<typeof validate>[2],
): Promise<Record<string, string[]>> {
  try {
    await validate(schema, data, options)
    return {}
  } catch (error) {
    if (error instanceof ValidationException) return error.errors
    throw error
  }
}

/** The single message of field `a` when `schema` validates `value`, or undefined. */
async function message(schema: SchemaLike, value: unknown): Promise<string | undefined> {
  return (await errors(v.object({ a: schema }), { a: value })).a?.[0]
}

describe('presence', () => {
  it("requires a value by default, as Laravel's required rule", async () => {
    for (const value of [undefined, null, '', '   ', []]) {
      expect(await message(v.any(), value)).toBe('The a field is required.')
    }
    expect(await message(v.any(), 0)).toBeUndefined()
    expect(await message(v.any(), false)).toBeUndefined()
  })

  it('allows null with nullable() and a missing key with sometimes()', async () => {
    const schema = v.object({ a: v.string().nullable(), b: v.string().sometimes() })
    expect(await validate(schema, { a: null })).toEqual({ a: null })
    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<{ a: string | null; b?: string }>()
    // sometimes() without nullable(): a present null still fails the type rule, as in Laravel.
    expect(await errors(schema, { a: null, b: null })).toEqual({
      b: ['The b field must be a string.'],
    })
  })

  it('fills a missing key with default()', async () => {
    const schema = v.object({ per_page: v.integer().default(15) })
    expect(await validate(schema, {})).toEqual({ per_page: 15 })
    expect(await validate(schema, { per_page: '50' })).toEqual({ per_page: 50 })
    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<{ per_page: number }>()
  })

  it('makes fields required on conditions', async () => {
    const schema = v.object({
      type: v.enum(['person', 'company']),
      company: v.string().requiredIf('type', 'company'),
      vat: v.string().requiredWith('company'),
      phone: v.string().requiredWithout('email'),
      email: v.string().sometimes(),
      nickname: v.string().requiredUnless('type', 'company'),
    })
    expectTypeOf<Infer<typeof schema>['company']>().toEqualTypeOf<string | undefined>()
    expect(await errors(schema, { type: 'company', email: 'x' })).toEqual({
      company: ['The company field is required when type is company.'],
    })
    expect(await errors(schema, { type: 'person', company: 'Acme' })).toEqual({
      vat: ['The vat field is required when company is present.'],
      phone: ['The phone field is required when email is not present.'],
      nickname: ['The nickname field is required unless type is in company.'],
    })
    expect(
      await validate(schema, { type: 'company', company: 'Acme', vat: '1', phone: '2' }),
    ).toEqual({ type: 'company', company: 'Acme', vat: '1', phone: '2' })
  })

  it('refuses prohibited fields', async () => {
    const schema = v.object({
      role: v.string(),
      secret: v.string().prohibited(),
      team: v.string().prohibitedIf('role', 'guest'),
      admin_note: v.string().prohibitedUnless('role', ['admin']),
    })
    expect(
      await errors(schema, { role: 'guest', secret: 'x', team: 'a', admin_note: 'n' }),
    ).toEqual({
      secret: ['The secret field is prohibited.'],
      team: ['The team field is prohibited when role is guest.'],
      admin_note: ['The admin note field is prohibited unless role is in admin.'],
    })
    expect(await validate(schema, { role: 'admin', admin_note: 'n' })).toEqual({
      role: 'admin',
      admin_note: 'n',
    })
  })
})

describe('strings', () => {
  it('checks sizes in characters', async () => {
    expect(await message(v.string().min(3), 'ab')).toBe(
      'The a field must be at least 3 characters.',
    )
    expect(await message(v.string().max(3), 'abcd')).toBe(
      'The a field must not be greater than 3 characters.',
    )
    expect(await message(v.string().size(2), '日本')).toBeUndefined()
    expect(await message(v.string().between(2, 3), 'a')).toBe(
      'The a field must be between 2 and 3 characters.',
    )
    expect(await message(v.string(), 5)).toBe('The a field must be a string.')
  })

  it('checks formats', async () => {
    const cases: [SchemaLike, unknown, unknown, string][] = [
      [v.string().email(), 'a@b.test', 'a@', 'The a field must be a valid email address.'],
      [
        v.string().url(),
        'https://a.test/x',
        'javascript:alert(1)',
        'The a field must be a valid URL.',
      ],
      [
        v.string().uuid(),
        '0190b6f4-2c1b-7cc4-a7a9-7f0b6a9f6d11',
        'nope',
        'The a field must be a valid UUID.',
      ],
      [
        v.string().ulid(),
        '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        'nope',
        'The a field must be a valid ULID.',
      ],
      [v.string().alpha(), 'Ünïcode', 'a1', 'The a field must only contain letters.'],
      [
        v.string().alphaNum(),
        'abc123',
        'a-b',
        'The a field must only contain letters and numbers.',
      ],
      [
        v.string().alphaDash(),
        'a_b-1',
        'a b',
        'The a field must only contain letters, numbers, dashes, and underscores.',
      ],
      [v.string().regex(/^\d+$/g), '123', '12a', 'The a field format is invalid.'],
      [v.string().notRegex(/admin/), 'bob', 'admin1', 'The a field format is invalid.'],
      [
        v.string().startsWith('a', 'b'),
        'bob',
        'cat',
        'The a field must start with one of the following: a, b.',
      ],
      [
        v.string().endsWith('.png'),
        'x.png',
        'x.gif',
        'The a field must end with one of the following: .png.',
      ],
      [v.string().lowercase(), 'abc', 'aBc', 'The a field must be lowercase.'],
      [v.string().uppercase(), 'ABC', 'aBc', 'The a field must be uppercase.'],
      [v.string().ip(), '::1', '999.1.1.1', 'The a field must be a valid IP address.'],
      [v.string().ipv4(), '10.0.0.1', '::1', 'The a field must be a valid IPv4 address.'],
      [v.string().json(), '{"a":1}', '{a:1}', 'The a field must be a valid JSON string.'],
      [
        v.string().hexColor(),
        '#a1b2c3',
        '#abcde',
        'The a field must be a valid hexadecimal color.',
      ],
      [v.string().digits(4), '0123', '123', 'The a field must be 4 digits.'],
      [v.string().in(['draft', 'published']), 'draft', 'x', 'The selected a is invalid.'],
      [v.string().notIn(['admin']), 'bob', 'admin', 'The selected a is invalid.'],
    ]
    for (const [schema, good, bad, expected] of cases) {
      expect(await message(schema, good), String(good)).toBeUndefined()
      expect(await message(schema, bad), String(bad)).toBe(expected)
    }
  })

  it('keeps a global pattern stable between runs', async () => {
    const schema = v.string().regex(/^a/g)
    for (let i = 0; i < 3; i++) expect(await message(schema, 'abc')).toBeUndefined()
  })

  it('converts in order with trim(), toLowerCase() and transform()', async () => {
    const schema = v.object({
      email: v.string().trim().toLowerCase().email(),
      tags: v.string().transform((text) => text.split(',')),
    })
    const output = await validate(schema, { email: '  Ann@Example.TEST ', tags: 'a,b' })
    expect(output).toEqual({ email: 'ann@example.test', tags: ['a', 'b'] })
    expectTypeOf(output).toEqualTypeOf<{ email: string; tags: string[] }>()
  })
})

describe('numbers and booleans', () => {
  it('converts form text', async () => {
    const schema = v.object({ n: v.number(), i: v.integer(), b: v.boolean(), off: v.boolean() })
    expect(await validate(schema, { n: '4.5', i: '-7', b: 'on', off: '0' })).toEqual({
      n: 4.5,
      i: -7,
      b: true,
      off: false,
    })
    expect(await message(v.integer(), '4.5')).toBe('The a field must be an integer.')
    expect(await message(v.number(), 'abc')).toBe('The a field must be a number.')
    expect(await message(v.number(), Number.POSITIVE_INFINITY)).toBe(
      'The a field must be a number.',
    )
    expect(await message(v.boolean(), 'maybe')).toBe('The a field must be true or false.')
  })

  it('checks values', async () => {
    expect(await message(v.integer().min(18), 17)).toBe('The a field must be at least 18.')
    expect(await message(v.integer().max(5), 6)).toBe('The a field must not be greater than 5.')
    expect(await message(v.number().between(1, 2), 3)).toBe('The a field must be between 1 and 2.')
    expect(await message(v.number().multipleOf(0.5), 1.5)).toBeUndefined()
    expect(await message(v.number().multipleOf(0.5), 1.2)).toBe(
      'The a field must be a multiple of 0.5.',
    )
    expect(await message(v.number().decimal(2), 1.25)).toBeUndefined()
    expect(await message(v.number().decimal(2), 1.2)).toBe(
      'The a field must have 2 decimal places.',
    )
    expect(await message(v.integer().digitsBetween(2, 3), 1234)).toBe(
      'The a field must be between 2 and 3 digits.',
    )
    expect(await message(v.boolean().accepted(), 'yes')).toBeUndefined()
    expect(await message(v.boolean().accepted(), 'no')).toBe('The a field must be accepted.')
    expect(await message(v.boolean().declined(), 'off')).toBeUndefined()
  })

  it('compares with other fields', async () => {
    const schema = v.object({
      min: v.integer(),
      max: v.integer().gt('min'),
      cap: v.integer().lte(10),
    })
    expect(await errors(schema, { min: 5, max: 5, cap: 11 })).toEqual({
      max: ['The max field must be greater than 5.'],
      cap: ['The cap field must be less than or equal to 10.'],
    })
  })
})

describe('enums, dates, lists, objects and unions', () => {
  it('narrows enums and literals', async () => {
    const Status = { Draft: 'draft', Published: 'published' } as const
    const schema = v.object({
      status: v.enum(Status),
      level: v.enum([1, 2, 3]),
      kind: v.literal('post'),
    })
    const output = await validate(schema, { status: 'draft', level: '2', kind: 'post' })
    expect(output).toEqual({ status: 'draft', level: 2, kind: 'post' })
    expectTypeOf(output).toEqualTypeOf<{
      status: 'draft' | 'published'
      level: 1 | 2 | 3
      kind: 'post'
    }>()
    expect(await message(v.enum(['a']), 'b')).toBe('The selected a is invalid.')
  })

  it('reads dates and compares them', async () => {
    const schema = v.object({
      starts_on: v.date().after('2026-01-01'),
      ends_on: v.date().afterOrEqual('starts_on'),
      at: v.datetime(),
    })
    const output = await validate(schema, {
      starts_on: '2026-12-06',
      ends_on: '2026-12-06',
      at: '2026-12-06T09:30',
    })
    expect(String(output.starts_on)).toBe('2026-12-06')
    expect(String(output.at)).toBe('2026-12-06T09:30:00Z')
    expectTypeOf(output.at).toEqualTypeOf<Temporal.Instant>()
    expect(
      await errors(schema, { starts_on: '2025-12-31', ends_on: '2025-01-01', at: 'x' }),
    ).toEqual({
      starts_on: ['The starts on field must be a date after 2026-01-01.'],
      ends_on: ['The ends on field must be a date after or equal to starts on.'],
      at: ['The at field must be a valid date.'],
    })
    expect(await message(v.date(), '2026-02-30')).toBe('The a field must be a valid date.')
    expect(await message(v.date().before('tomorrow'), '1999-01-01')).toBeUndefined()
  })

  it('validates lists and their items', async () => {
    const schema = v.object({ tags: v.array(v.string().max(5)).min(1).max(3).distinct() })
    expect(await errors(schema, { tags: ['a', 'a', 'b', 'toolong'] })).toEqual({
      tags: [
        'The tags field must not have more than 3 items.',
        'The tags field has a duplicate value.',
      ],
      'tags.3': ['The tags.3 field must not be greater than 5 characters.'],
    })
    expect(await message(v.array(v.string()), 'x')).toBe('The a field must be an array.')
    expect(await message(v.array(v.string()), [])).toBe('The a field is required.')
  })

  it('drops unknown keys and validates records', async () => {
    const schema = v.object({
      profile: v.object({ name: v.string() }),
      scores: v.record(v.integer()),
    })
    expect(
      await validate(schema, { profile: { name: 'Ann', role: 'admin' }, scores: { a: '1' }, x: 1 }),
    ).toEqual({ profile: { name: 'Ann' }, scores: { a: 1 } })
    expect(await message(v.object({}), ['x'])).toBe('The a field must be an object.')
  })

  it('takes the first union member that passes', async () => {
    const schema = v.union([v.integer(), v.string().email()])
    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<number | string>()
    expect(await validate(v.object({ id: schema }), { id: '42' })).toEqual({ id: 42 })
    expect(await validate(v.object({ id: schema }), { id: 'a@b.test' })).toEqual({ id: 'a@b.test' })
    expect(await message(schema, 'nope')).toBe('The a field is invalid.')
  })
})

describe('comparisons between fields', () => {
  it('checks confirmed, same and different', async () => {
    const schema = v.object({
      password: v.string().confirmed(),
      email: v.string(),
      backup_email: v.string().different('email'),
      repeat: v.string().same('email'),
    })
    expect(
      await errors(schema, {
        password: 'secret',
        password_confirmation: 'other',
        email: 'a',
        backup_email: 'a',
        repeat: 'b',
      }),
    ).toEqual({
      password: ['The password field confirmation does not match.'],
      backup_email: ['The backup email field and email must be different.'],
      repeat: ['The repeat field must match email.'],
    })
  })
})

describe('custom rules', () => {
  class Uppercase implements ValidationRule {
    validate(attribute: string, value: unknown, fail: (message: string) => void): void {
      if (String(value) !== String(value).toUpperCase()) fail(`The ${attribute} must be uppercase.`)
    }
  }

  it('runs closures and rule objects after the other rules pass', async () => {
    let calls = 0
    const schema = v.object({
      code: v
        .string()
        .min(2)
        .rule(new Uppercase())
        .rule(async (_attribute, value, fail) => {
          calls++
          await new Promise((resolve) => setTimeout(resolve, 5))
          if (value === 'XX') fail('The {attribute} is taken.')
        }),
      name: v.string(),
    })
    expect(await errors(schema, { code: 'x' })).toEqual({
      code: ['The code field must be at least 2 characters.'],
      name: ['The name field is required.'],
    })
    expect(calls).toBe(0)
    // The async message keeps its field's place before `name`.
    expect(await errors(schema, { code: 'XX' })).toEqual({
      code: ['The code is taken.'],
      name: ['The name field is required.'],
    })
    expect(await errors(schema, { code: 'ab', name: 'n' })).toEqual({
      code: ['The code must be uppercase.'],
    })
  })

  it('stops at the first failure with bail()', async () => {
    expect((await errors(v.object({ a: v.string().min(5).email() }), { a: 'x' })).a).toHaveLength(2)
    expect(
      (await errors(v.object({ a: v.string().bail().min(5).email() }), { a: 'x' })).a,
    ).toHaveLength(1)
  })

  it('adds rule methods with macro()', async () => {
    v.macro(StringSchema, 'slug', function () {
      return this.regex(/^[a-z0-9-]+$/)
    })
    const schema = (v.string() as StringSchema & { slug(): StringSchema }).slug()
    expect(await message(schema, 'Not a slug')).toBe('The a field format is invalid.')
    expect(await message(schema, 'a-slug')).toBeUndefined()
  })

  it('never changes a schema it extends', async () => {
    const base = v.string()
    const short = base.max(2)
    expect(await message(base, 'long text')).toBeUndefined()
    expect(await message(short, 'long text')).toBeDefined()
  })
})

describe('the translator hook', () => {
  afterEach(() => Container.setInstance(undefined))

  it('asks a bound translator for messages and field names', async () => {
    const app = Application.configure({ basePath: process.cwd() }).create()
    const seen: string[] = []
    app.instance(TRANSLATOR_KEY, {
      translate(key: string, params: Record<string, unknown>) {
        seen.push(key)
        if (key === 'validation.attributes.email') return 'E-Mail-Adresse'
        if (key === 'validation.required')
          return `Das Feld ${String(params.attribute)} ist erforderlich.`
        return undefined
      },
    })
    expect(await errors(v.object({ email: v.string() }), {})).toEqual({
      email: ['Das Feld E-Mail-Adresse ist erforderlich.'],
    })
    expect(seen).toContain('validation.custom.email.required')
  })

  it('translates the exception summary, "(and N more errors)" included', async () => {
    const app = Application.configure({ basePath: process.cwd() }).create()
    const german: Record<string, string> = {
      'validation.required': '{attribute} fehlt.',
      '(and {count} more errors)': '(und {count} weitere Fehler)',
      '(and {count} more error)': '(und {count} weiterer Fehler)',
    }
    app.instance(TRANSLATOR_KEY, {
      translate: (key: string, params: Record<string, unknown>) =>
        german[key]?.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name])),
    })
    const schema = v.object({ a: v.string(), b: v.string(), c: v.string() })
    const many = await validate(schema, {}).catch((error: unknown) => error)
    expect((many as ValidationException).message).toBe('a fehlt. (und 2 weitere Fehler)')
    const two = await validate(v.object({ a: v.string(), b: v.string() }), {}).catch(
      (error: unknown) => error,
    )
    expect((two as ValidationException).message).toBe('a fehlt. (und 1 weiterer Fehler)')
  })
})

describe('found by the review', () => {
  it('reports async and custom failures inside a union member', async () => {
    const schema = v.union([
      v.string().rule((_attribute, _value, fail) => fail('bad')),
      v.integer(),
    ])
    expect(await errors(v.object({ a: schema }), { a: 'x' })).toEqual({ a: ['bad'] })
  })

  it('runs no conversion after a failed check, so a 422 is not a 500', async () => {
    const schema = v.object({
      j: v
        .string()
        .json()
        .transform((text) => JSON.parse(text) as unknown),
    })
    expect(await errors(schema, { j: '{bad' })).toEqual({
      j: ['The j field must be a valid JSON string.'],
    })
    expect(await validate(schema, { j: '{"a":1}' })).toEqual({ j: { a: 1 } })
  })

  it('transforms objects and lists after their fields and items are validated', async () => {
    const schema = v.object({
      o: v.object({ age: v.integer() }).transform((o) => o.age + 1),
      list: v.array(v.integer()).transform((items) => items.join('+')),
    })
    expect(await validate(schema, { o: { age: '42' }, list: ['1', 2] })).toEqual({
      o: 43,
      list: '1+2',
    })
    expect(await errors(schema, { o: { age: 'x' }, list: [1] })).toEqual({
      'o.age': ['The o.age field must be an integer.'],
    })
  })

  it('gives custom rules the value at their place in the chain', async () => {
    const schema = v.object({
      a: v
        .string()
        .rule((_attribute, value, fail) => {
          if (typeof value !== 'string') fail(`got ${typeof value}`)
        })
        .transform((text) => text.split(',')),
    })
    expect(await validate(schema, { a: 'x,y' })).toEqual({ a: ['x', 'y'] })
  })

  it('counts decimal places as sent', async () => {
    const schema = v.object({ p: v.number().decimal(2) })
    expect(await validate(schema, { p: '10.50' })).toEqual({ p: 10.5 })
    expect(await validate(schema, { p: '10.00' })).toEqual({ p: 10 })
    expect(await errors(schema, { p: '10.5' })).toEqual({
      p: ['The p field must have 2 decimal places.'],
    })
  })

  it('refuses dates with anything after them', async () => {
    for (const text of ['2026-12-06garbage', '2026-12-06T99:99', '2026-12-06T09:30x']) {
      expect(await message(v.date(), text), text).toBe('The a field must be a valid date.')
      expect(await message(v.datetime(), text), text).toBe('The a field must be a valid date.')
    }
    expect(
      String((await validate(v.object({ a: v.date() }), { a: '2026-12-06T09:30:00Z' })).a),
    ).toBe('2026-12-06')
    expect(
      String((await validate(v.object({ a: v.datetime() }), { a: '2026-12-06T09:30+01:00' })).a),
    ).toBe('2026-12-06T08:30:00Z')
  })

  it('does not compare with an empty other field as if it were 0', async () => {
    const schema = v.object({ min: v.integer().nullable(), max: v.integer().gt('min') })
    expect(await errors(schema, { min: null, max: 5 })).toEqual({
      max: ['The max field must be greater than min.'],
    })
  })
})

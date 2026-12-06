import { Container } from '@amphion/core'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DB, Schema } from '../../database/src/index.ts'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import {
  PresenceVerifierMissingException,
  type SchemaLike,
  ValidationException,
  v,
  validate,
} from '../src/index.ts'

async function errors(schema: SchemaLike, data: unknown): Promise<Record<string, string[]>> {
  try {
    await validate(schema, data)
    return {}
  } catch (error) {
    if (error instanceof ValidationException) return error.errors
    throw error
  }
}

describe.each(dialects())('unique and exists on $name', (dialect) => {
  useDatabase(dialect)

  beforeAll(async () => {
    await Schema.create('users', (table) => {
      table.id()
      table.string('email')
      table.integer('team_id').nullable()
      table.timestamp('deleted_at').nullable()
    })
    await DB.table('users').insert([
      { email: 'taken@example.test', team_id: 1, deleted_at: null },
      { email: 'gone@example.test', team_id: 1, deleted_at: '2026-01-01 00:00:00' },
    ])
  })

  it('refuses a value that exists, with the column from the field name', async () => {
    const schema = v.object({ email: v.string().email().unique('users') })
    expect(await errors(schema, { email: 'taken@example.test' })).toEqual({
      email: ['The email has already been taken.'],
    })
    expect(await errors(schema, { email: 'new@example.test' })).toEqual({})
  })

  it('ignores a row and adds conditions', async () => {
    const first = (await DB.table('users').where('email', 'taken@example.test').first()) as {
      id: number
    }
    const updating = v.object({ email: v.string().unique('users', { ignore: first.id }) })
    expect(await errors(updating, { email: 'taken@example.test' })).toEqual({})
    const otherTeam = v.object({
      address: v.string().unique('users', { column: 'email', where: { team_id: 2 } }),
    })
    expect(await errors(otherTeam, { address: 'taken@example.test' })).toEqual({})
    const live = v.object({ email: v.string().unique('users', { where: { deleted_at: null } }) })
    expect(await errors(live, { email: 'gone@example.test' })).toEqual({})
  })

  it('requires a row with exists, for every list item', async () => {
    const schema = v.object({ owners: v.array(v.integer().exists('users', 'id')) })
    expect(await errors(schema, { owners: ['1', 999] })).toEqual({
      'owners.1': ['The selected owners.1 is invalid.'],
    })
  })

  it('runs database rules only when the other rules pass', async () => {
    const schema = v.object({ email: v.string().email().unique('users') })
    expect(await errors(schema, { email: 'taken' })).toEqual({
      email: ['The email field must be a valid email address.'],
    })
  })

  it('treats values as bindings, never as SQL', async () => {
    const schema = v.object({ email: v.string().unique('users') })
    expect(await errors(schema, { email: "x' or '1'='1" })).toEqual({})
  })
})

describe('without the database', () => {
  afterEach(() => Container.setInstance(undefined))

  it('fails with a clear error', async () => {
    await expect(
      validate(v.object({ email: v.string().unique('users') }), { email: 'a' }),
    ).rejects.toBeInstanceOf(PresenceVerifierMissingException)
  })
})

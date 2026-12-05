import { Schema } from '@amphion/database'
import { HASH_MANAGER_KEY, HashManager } from '@amphion/hash'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../database/test/dialects.ts'
import { Model, OrmException } from '../src/index.ts'

class Member extends Model {
  static table = 'members'
  static fillable = ['name', 'password']
  static casts = { password: 'hashed' } as const
  declare id: number
  declare name: string
  declare password: string
}

// Cheap costs keep the suite fast.
const hasher = new HashManager({
  argon: { memory: 1024, time: 1, threads: 1 },
  bcrypt: { rounds: 4 },
})

describe.each(dialects())('the hashed cast on $name', (dialect) => {
  const db = useDatabase(dialect)

  beforeEach(async () => {
    db.app.instance(HASH_MANAGER_KEY, hasher)
    await Schema.dropIfExists('members')
    await Schema.create('members', (table) => {
      table.id()
      table.string('name')
      table.string('password')
      table.timestamps()
    })
  })

  it('hashes the value when the model is created', async () => {
    const member = await Member.create({ name: 'Ada', password: 'secret' })
    expect(member.password).toMatch(/^\$argon2id\$/)
    const stored = await Member.findOrFail(member.id)
    expect(stored.password).toBe(member.password)
    expect(await hasher.check('secret', stored.password)).toBe(true)
  })

  it('hashes a changed value on update, and leaves an unchanged one alone', async () => {
    const member = await Member.create({ name: 'Ada', password: 'secret' })
    const first = member.password
    await member.update({ name: 'Ada L.' })
    expect(member.password).toBe(first)
    await member.update({ password: 'new-secret' })
    expect(member.password).not.toBe(first)
    expect(await hasher.check('new-secret', (await Member.findOrFail(member.id)).password)).toBe(
      true,
    )
  })

  it('hashes a value assigned before increment() or decrement()', async () => {
    const member = await Member.create({ name: 'Ada', password: 'secret' })
    await Schema.table('members', (table) => {
      table.integer('logins').default(0)
    })
    member.password = 'changed'
    await member.increment('logins')
    const stored = await Member.findOrFail(member.id)
    expect(stored.password).toMatch(/^\$argon2id\$/)
    expect(await hasher.check('changed', stored.password)).toBe(true)
    await member.decrement('logins', 1, { password: 'again' })
    expect(await hasher.check('again', (await Member.findOrFail(member.id)).password)).toBe(true)
  })

  it('keeps a value that is already a hash of the configured algorithm', async () => {
    const hash = await hasher.make('secret')
    const member = await Member.create({ name: 'Ada', password: hash })
    expect(member.password).toBe(hash)
  })

  it('refuses a hash of another algorithm (Laravel verifies the configuration)', async () => {
    const bcrypt = await hasher.driver('bcrypt').make('secret')
    await expect(Member.create({ name: 'Ada', password: bcrypt })).rejects.toThrow(OrmException)
  })
})

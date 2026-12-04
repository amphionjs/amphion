// laravel.com/docs/12.x/eloquent-mutators and eloquent-serialization.
import { Application } from '@amphion/core'
import { DB, Schema } from '@amphion/database'
import { Encrypter, generateKey } from '@amphion/encryption'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../../database/test/dialects.ts'
import { type Casts, type CastsAttributes, Model } from '../../src/index.ts'
import { migrate, User } from './models.ts'

/** A custom cast class (eloquent-mutators: Custom Casts). */
class AsMoney
  implements
    CastsAttributes<{ amount: number; currency: string }, { amount: number; currency: string }>
{
  get(value: unknown): { amount: number; currency: string } {
    const [amount, currency] = String(value).split(' ')
    return { amount: Number(amount), currency: currency ?? 'USD' }
  }
  set(value: { amount: number; currency: string }): string {
    return `${value.amount} ${value.currency}`
  }
}

class Account extends Model {
  static fillable: string[] = [
    'options',
    'tags',
    'secret',
    'secret_json',
    'is_admin',
    'balance',
    'birthday',
    'paid_at',
    'price',
  ]
  static casts: Casts = {
    is_admin: 'boolean',
    options: 'array',
    tags: 'collection',
    secret: 'encrypted',
    secret_json: 'encrypted:json',
    birthday: 'date',
    paid_at: 'datetime',
    price: 'decimal:2',
    balance: AsMoney,
  }
  declare id: number
}

describe.each(dialects())('Eloquent docs: mutators and serialization on $name', (dialect) => {
  const db = useDatabase(dialect)

  beforeEach(async () => {
    if (!db.app.bound(Encrypter)) db.app.instance(Encrypter, new Encrypter({ key: generateKey() }))
    expect(Application.getInstance()).toBe(db.app)
    await migrate()
    await Schema.dropIfExists('accounts')
    await Schema.create('accounts', (table) => {
      table.id()
      table.boolean('is_admin').default(false)
      table.text('options').nullable()
      table.text('tags').nullable()
      table.text('secret').nullable()
      table.text('secret_json').nullable()
      table.date('birthday').nullable()
      table.timestamp('paid_at').nullable()
      table.decimal('price', 8, 2).nullable()
      table.string('balance').nullable()
      table.timestamps()
    })
  })

  it('Accessors and Mutators (getters and setters)', async () => {
    const user = await User.create({
      name: 'Taylor',
      email: 't@example.com',
      first_name: 'Taylor',
      last_name: 'Otwell',
    })
    expect(user.full_name).toBe('Taylor Otwell')
  })

  it('Attribute Casting', async () => {
    const account = await Account.create({
      is_admin: 1,
      options: { notify: true },
      tags: ['a', 'b'],
      secret: 'hunter2',
      secret_json: { pin: 1234 },
      birthday: '1990-05-15',
      paid_at: new Date('2026-12-04T10:00:00Z'),
      price: 9.5,
      balance: { amount: 10, currency: 'EUR' },
    })
    const fresh = await Account.findOrFail(account.id)
    const value = (key: string) => fresh.getAttribute(key)
    expect(value('is_admin')).toBe(true)
    expect(value('options')).toEqual({ notify: true })
    expect((value('tags') as { all(): unknown[] }).all()).toEqual(['a', 'b'])
    expect(value('secret')).toBe('hunter2')
    expect(value('secret_json')).toEqual({ pin: 1234 })
    expect(String(value('birthday'))).toBe('1990-05-15')
    expect(String(value('paid_at'))).toBe('2026-12-04T10:00:00Z')
    expect(value('price')).toBe('9.50')
    expect(value('balance')).toEqual({ amount: 10, currency: 'EUR' })

    // Encrypted values are not readable in the table.
    const raw = await DB.table('accounts').where('id', account.id).first()
    expect(String(raw?.secret)).not.toContain('hunter2')
    expect(String(raw?.balance)).toBe('10 EUR')

    // $user->options['key'] = $value: changes inside casted values are saved.
    ;(fresh.getAttribute('options') as Record<string, unknown>).notify = false
    expect(fresh.isDirty('options')).toBe(true)
    // Re-reading an encrypted value is not dirty, although its ciphertext would differ.
    expect(fresh.isDirty('secret')).toBe(false)
    await fresh.save()
    expect((await Account.findOrFail(account.id)).getAttribute('options')).toEqual({
      notify: false,
    })
  })

  it('Serializing to Arrays and JSON: hidden, visible, appends', async () => {
    const user = await User.create({
      name: 'T',
      email: 't@example.com',
      password: 'secret',
      first_name: 'T',
      last_name: 'O',
    })
    // return $user->toArray(); return (string) $user->toJson();
    expect(user.toArray().password).toBeUndefined()
    expect(JSON.parse(JSON.stringify(user)).email).toBe('t@example.com')
    // $user->makeVisible('attribute')->toArray(); makeHidden
    expect(user.makeVisible('password').toArray().password).toBe('secret')
    expect(user.makeHidden('email').toArray().email).toBeUndefined()
    // $user->append('full_name')->toArray();
    expect(user.append('full_name').toArray().full_name).toBe('T O')
    // Date serialization: ISO 8601.
    expect(String(user.toArray().created_at)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    // Relations are serialized too: $user->load('posts')->toJson()
    await user.posts().create({ title: 'P' })
    await user.load('posts')
    expect((user.toArray().posts as unknown[]).length).toBe(1)
  })
})

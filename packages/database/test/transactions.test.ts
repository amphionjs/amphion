import { RequestContext } from '@amphion/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { connectionInternals } from '../src/connection.ts'
import { DB, Schema } from '../src/index.ts'
import { dialects, useDatabase } from './dialects.ts'

describe.each(dialects())('transactions on $name', (dialect) => {
  useDatabase(dialect)

  beforeEach(async () => {
    await Schema.dropIfExists('accounts')
    await Schema.create('accounts', (table) => {
      table.id()
      table.string('owner')
      table.integer('balance')
    })
    await DB.table('accounts').insert([
      { owner: 'a', balance: 100 },
      { owner: 'b', balance: 0 },
    ])
  })

  const balance = (owner: string) =>
    DB.table('accounts').where('owner', owner).value<number>('balance')

  it('commits when the callback returns', async () => {
    const result = await DB.transaction(async () => {
      expect(DB.transactionLevel()).toBe(1)
      await DB.table('accounts').where('owner', 'a').decrement('balance', 30)
      await DB.table('accounts').where('owner', 'b').increment('balance', 30)
      return 'done'
    })
    expect(result).toBe('done')
    expect(DB.transactionLevel()).toBe(0)
    expect(await balance('a')).toBe(70)
    expect(await balance('b')).toBe(30)
  })

  it('rolls back every query inside when the callback throws', async () => {
    await expect(
      DB.transaction(async () => {
        await DB.table('accounts').where('owner', 'a').decrement('balance', 30)
        // A helper that knows nothing about the transaction still joins it.
        await (async () => DB.table('accounts').where('owner', 'b').increment('balance', 30))()
        throw new Error('insufficient funds')
      }),
    ).rejects.toThrow('insufficient funds')
    expect(await balance('a')).toBe(100)
    expect(await balance('b')).toBe(0)
  })

  it('turns nested transactions into savepoints', async () => {
    await DB.transaction(async () => {
      await DB.table('accounts').where('owner', 'a').update({ balance: 1 })
      await DB.transaction(async () => {
        expect(DB.transactionLevel()).toBe(2)
        await DB.table('accounts').where('owner', 'b').update({ balance: 2 })
        throw new Error('inner')
      }).catch(() => undefined)
      expect(DB.transactionLevel()).toBe(1)
    })
    expect(await balance('a')).toBe(1)
    expect(await balance('b')).toBe(0)
  })

  it('runs afterCommit callbacks only once the outer transaction commits', async () => {
    const calls: string[] = []
    await DB.transaction(async () => {
      await DB.afterCommit(() => calls.push('outer'))
      await DB.transaction(async () => {
        await DB.afterCommit(() => calls.push('inner'))
      })
      expect(calls).toEqual([])
    })
    expect(calls).toEqual(['outer', 'inner'])

    await DB.transaction(async () => {
      await DB.afterCommit(() => calls.push('lost'))
      throw new Error('rollback')
    }).catch(() => undefined)
    expect(calls).toEqual(['outer', 'inner'])

    await DB.afterCommit(() => calls.push('now'))
    expect(calls.at(-1)).toBe('now')
  })

  it.skipIf(dialect.name === 'sqlite')('keeps concurrent transactions apart', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const first = DB.transaction(async () => {
      await DB.table('accounts').where('owner', 'a').update({ balance: 555 })
      await gate
    })
    // Outside the transaction, the uncommitted change is invisible.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await balance('a')).toBe(100)
    release()
    await first
    expect(await balance('a')).toBe(555)
  })
})

describe.skipIf(!process.env.DB_PG_URL)('read and write connections', () => {
  const db = useDatabase(
    { name: 'pgsql', url: process.env.DB_PG_URL as string },
    {
      config: {
        connections: {
          split: {
            driver: 'pgsql',
            url: process.env.DB_PG_URL,
            read: { url: process.env.DB_PG_URL },
            write: { url: process.env.DB_PG_URL },
            sticky: true,
          },
        },
      },
    },
  )

  it('reads from the read pool until a write in the same request (sticky)', async () => {
    const connection = db.manager.connection('split')
    const internals = connectionInternals(connection)
    expect(internals.executor('read')).not.toBe(internals.executor('write'))
    await RequestContext.run(async () => {
      expect(internals.executor('read')).not.toBe(internals.executor('write'))
      await connection.statement('select 1')
      expect(internals.executor('read')).toBe(internals.executor('write'))
    })
    // A new request starts on the read pool again.
    await RequestContext.run(async () => {
      expect(internals.executor('read')).not.toBe(internals.executor('write'))
    })
  })
})

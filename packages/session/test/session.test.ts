import { describe, expect, it } from 'vitest'
import { isValidSessionId, MemorySessionHandler, MessageBag, Session } from '../src/index.ts'

const hour = 60 * 60 * 1000

async function started(handler = new MemorySessionHandler(hour), id?: string): Promise<Session> {
  return new Session('test_session', handler, id).start()
}

/** Saves the session and starts it again, as the next request would. */
async function nextRequest(session: Session): Promise<Session> {
  await session.save()
  return started(session.getHandler() as MemorySessionHandler, session.getId())
}

describe('Session', () => {
  it('starts with a valid id and a CSRF token', async () => {
    const session = await started()
    expect(isValidSessionId(session.getId())).toBe(true)
    expect(session.token()).toMatch(/^[A-Za-z0-9_-]{40}$/)
  })

  it('replaces an id that is not a session id', () => {
    const handler = new MemorySessionHandler(hour)
    for (const id of ['short', '../../etc/passwd', `${'a'.repeat(40)}!`, 42, undefined]) {
      const session = new Session('s', handler, id)
      expect(isValidSessionId(session.getId())).toBe(true)
      expect(session.getId()).not.toBe(id)
    }
  })

  it('does not adopt an id the store does not know (strict mode)', async () => {
    const planted = 'a'.repeat(40)
    const session = await started(new MemorySessionHandler(hour), planted)
    expect(session.getId()).not.toBe(planted)
  })

  it('stores values with dot paths and keeps them across requests', async () => {
    const first = await started()
    first.put('user.name', 'Ada').put({ locale: 'en', theme: null })
    first.push('user.teams', 'core')
    first.increment('visits')
    first.increment('visits', 2)
    const second = await nextRequest(first)
    expect(second.get('user')).toEqual({ name: 'Ada', teams: ['core'] })
    expect(second.get('visits')).toBe(3)
    expect(second.exists('theme')).toBe(true)
    expect(second.has('theme')).toBe(false)
    expect(second.missing('nothing')).toBe(true)
    expect(second.get('nothing', () => 'computed')).toBe('computed')
    expect(second.token()).toBe(first.token())
  })

  it('pulls, forgets, remembers and flushes', async () => {
    const session = await started()
    session.put({ a: 1, b: { c: 2, d: 3 } })
    expect(session.pull('a')).toBe(1)
    expect(session.exists('a')).toBe(false)
    session.forget('b.c')
    expect(session.get('b')).toEqual({ d: 3 })
    expect(await session.remember('r', () => 'first')).toBe('first')
    expect(await session.remember('r', () => 'second')).toBe('first')
    expect(session.only(['r'])).toEqual({ r: 'first' })
    session.flush()
    expect(session.all()).toEqual({})
  })

  it('refuses keys that would pollute a prototype', async () => {
    const session = await started()
    expect(() => session.put('__proto__.polluted', true)).toThrow(TypeError)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('keeps flash data for exactly one more request', async () => {
    const first = await started()
    first.flash('status', 'Saved!')
    first.now('instant', 'only now')
    expect(first.get('instant')).toBe('only now')
    const second = await nextRequest(first)
    expect(second.get('status')).toBe('Saved!')
    expect(second.exists('instant')).toBe(false)
    const third = await nextRequest(second)
    expect(third.exists('status')).toBe(false)
  })

  it('reflashes and keeps flash data', async () => {
    const first = await started()
    first.flash('a', 1).flash('b', 2)
    const second = await nextRequest(first)
    second.keep('a')
    const third = await nextRequest(second)
    expect(third.get('a')).toBe(1)
    expect(third.exists('b')).toBe(false)
    third.reflash()
    const fourth = await nextRequest(third)
    expect(fourth.get('a')).toBe(1)
  })

  it('flashes old input and validation errors', async () => {
    const first = await started()
    first.flashInput({ email: 'ada@example.com', profile: { name: 'Ada' } })
    first.flash('errors', { default: { email: ['The email is taken.'] } })
    const second = await nextRequest(first)
    expect(second.hasOldInput()).toBe(true)
    expect(second.hasOldInput('email')).toBe(true)
    expect(second.getOldInput('profile.name')).toBe('Ada')
    expect(second.getOldInput('missing', 'x')).toBe('x')
    const errors = second.errors()
    expect(errors).toBeInstanceOf(MessageBag)
    expect(errors.first('email')).toBe('The email is taken.')
    expect(second.errors('other').any()).toBe(false)
  })

  it('regenerates the id and the token, keeping the data', async () => {
    const handler = new MemorySessionHandler(hour)
    const session = await started(handler)
    session.put('cart', [1])
    await session.save()
    const restarted = await started(handler, session.getId())
    const [oldId, oldToken] = [restarted.getId(), restarted.token()]
    await restarted.regenerate(true)
    expect(restarted.getId()).not.toBe(oldId)
    expect(restarted.token()).not.toBe(oldToken)
    expect(restarted.get('cart')).toEqual([1])
    // The old id no longer opens the session.
    expect(await handler.read(oldId)).toBeUndefined()
  })

  it('invalidates: no data, a new id and token, the old session deleted', async () => {
    const handler = new MemorySessionHandler(hour)
    const session = await started(handler)
    session.put('user_id', 1)
    await session.save()
    const restarted = await started(handler, session.getId())
    const oldToken = restarted.token()
    await restarted.invalidate()
    expect(restarted.exists('user_id')).toBe(false)
    expect(restarted.getId()).not.toBe(session.getId())
    expect(restarted.token()).not.toBe(oldToken)
    expect(await handler.read(session.getId())).toBeUndefined()
  })

  it('expires idle sessions', async () => {
    const handler = new MemorySessionHandler(-1)
    const session = await started(handler)
    session.put('a', 1)
    await session.save()
    expect(await handler.read(session.getId())).toBeUndefined()
  })
})

describe('MessageBag', () => {
  it("answers Laravel's questions", () => {
    const bag = new MessageBag({ email: ['Taken.', 'Too long.'], name: ['Required.'] })
    expect(bag.has('email')).toBe(true)
    expect(bag.has('age')).toBe(false)
    expect(bag.first()).toBe('Taken.')
    expect(bag.get('email')).toEqual(['Taken.', 'Too long.'])
    expect(bag.count()).toBe(3)
    expect(JSON.parse(JSON.stringify(bag))).toEqual({
      email: ['Taken.', 'Too long.'],
      name: ['Required.'],
    })
    expect(new MessageBag().isEmpty()).toBe(true)
  })
})

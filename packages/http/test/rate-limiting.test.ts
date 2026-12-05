import { Container, ServiceProvider } from '@amphion/core'
import { describe, expect, it } from 'vitest'
import {
  Limit,
  RateLimiter,
  RateLimiterService,
  Route,
  UnknownRateLimiterStoreException,
  USER_RESOLVER_KEY,
} from '../src/index.ts'
import { serve } from './helpers.ts'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('RateLimiterService', () => {
  const limiter = () => new RateLimiterService(new Container())

  it('counts hits, remaining attempts and the time left', async () => {
    const service = limiter()
    expect(await service.hit('send:1')).toBe(1)
    expect(await service.hit('send:1')).toBe(2)
    expect(await service.attempts('send:1')).toBe(2)
    expect(await service.remaining('send:1', 5)).toBe(3)
    expect(await service.tooManyAttempts('send:1', 2)).toBe(true)
    expect(await service.tooManyAttempts('send:1', 3)).toBe(false)
    const left = await service.availableIn('send:1')
    expect(left).toBeGreaterThan(55)
    expect(left).toBeLessThanOrEqual(60)
    await service.clear('send:1')
    expect(await service.attempts('send:1')).toBe(0)
    expect(await service.increment('send:1', 60, 3)).toBe(3)
  })

  it('runs a callback while attempts are left (attempt())', async () => {
    const service = limiter()
    const results = []
    for (let i = 0; i < 3; i++) results.push(await service.attempt('job', 2, () => 'ran'))
    expect(results).toEqual(['ran', 'ran', false])
    expect(await service.attempt('other', 1, () => undefined)).toBe(true)
  })

  it('starts a new window once the old one ends', async () => {
    const service = limiter()
    await service.hit('k', 0.1)
    await service.hit('k', 0.1)
    expect(await service.attempts('k')).toBe(2)
    await sleep(150)
    expect(await service.attempts('k')).toBe(0)
    expect(await service.hit('k', 0.1)).toBe(1)
  })

  it('refuses a store nothing registered', () => {
    const service = new RateLimiterService(new Container(), 'redis')
    expect(() => service.store()).toThrow(UnknownRateLimiterStoreException)
  })
})

describe('Limit', () => {
  it('builds windows like Laravel', () => {
    expect(Limit.perMinute(5)).toMatchObject({ maxAttempts: 5, decaySeconds: 60 })
    expect(Limit.perMinutes(10, 3)).toMatchObject({ maxAttempts: 3, decaySeconds: 600 })
    expect(Limit.perHour(100).by('ada').key).toBe('ada')
    expect(Limit.perDay(1).decaySeconds).toBe(86400)
    expect(() => Limit.perMinute(-1)).toThrow(TypeError)
  })
})

describe('the throttle middleware', () => {
  it('allows the limit, then answers 429 with Retry-After', async () => {
    const server = await serve({
      routes: () => Route.get('/ping', () => 'pong').middleware('throttle:3,1'),
    })
    const statuses = []
    for (let i = 0; i < 3; i++) {
      const response = await server.request('/ping')
      statuses.push(response.status)
      expect(response.headers.get('x-ratelimit-limit')).toBe('3')
      expect(response.headers.get('x-ratelimit-remaining')).toBe(String(2 - i))
    }
    expect(statuses).toEqual([200, 200, 200])
    const blocked = await server.request('/ping', { headers: { accept: 'application/json' } })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(blocked.headers.get('x-ratelimit-remaining')).toBe('0')
    expect(await blocked.json()).toMatchObject({
      message: 'Too Many Attempts.',
      code: 'E_TOO_MANY_REQUESTS',
    })
  })

  it('lets exactly the limit through when requests arrive at once', async () => {
    const server = await serve({
      routes: () => Route.post('/login', () => 'ok').middleware('throttle:5,1'),
    })
    const responses = await Promise.all(
      Array.from({ length: 25 }, () => server.request('/login', { method: 'POST' })),
    )
    const ok = responses.filter((response) => response.status === 200)
    expect(ok).toHaveLength(5)
  })

  it('applies named limiters, each limit with its own key', async () => {
    const server = await serve({
      routes: () => {
        RateLimiter.for('login', (ctx) => [
          Limit.perMinute(100),
          Limit.perMinute(2).by(ctx.request.input('email')),
        ])
        Route.post('/login', () => 'ok').middleware('throttle:login')
      },
    })
    const post = (email: string) =>
      server.request('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      })
    expect((await post('ada@example.com')).status).toBe(200)
    expect((await post('ada@example.com')).status).toBe(200)
    expect((await post('ada@example.com')).status).toBe(429)
    // Another email has its own counter.
    expect((await post('bob@example.com')).status).toBe(200)
  })

  it('uses a limit’s own response, and skips Limit.none()', async () => {
    const server = await serve({
      routes: () => {
        RateLimiter.for('uploads', () =>
          Limit.perMinute(1).response((_ctx, headers) => ({ slowDown: headers['retry-after'] })),
        )
        RateLimiter.for('free', () => Limit.none())
        Route.get('/upload', () => 'ok').middleware('throttle:uploads')
        Route.get('/free', () => 'ok').middleware('throttle:free')
      },
    })
    await server.request('/upload')
    const blocked = await server.request('/upload')
    expect(blocked.status).toBe(429)
    expect(Object.keys((await blocked.json()) as object)).toEqual(['slowDown'])
    for (let i = 0; i < 5; i++) expect((await server.request('/free')).status).toBe(200)
  })

  it('counts per user when an auth package resolves one', async () => {
    class Users extends ServiceProvider {
      register(): void {
        this.app.instance(USER_RESOLVER_KEY, async (ctx) => ctx.request.header('x-user'))
      }
    }
    const server = await serve({
      providers: [Users],
      routes: () => {
        Route.get('/ping', () => 'ok').middleware('throttle:1,1')
      },
    })
    const as = (id: string) => server.request('/ping', { headers: { 'x-user': id } })
    expect((await as('1')).status).toBe(200)
    expect((await as('2')).status).toBe(200)
    expect((await as('1')).status).toBe(429)
  })

  it('keeps a limit on its own counter when Limit.none() comes and goes', async () => {
    const server = await serve({
      routes: () => {
        RateLimiter.for('mixed', (ctx) => [
          ctx.request.header('x-admin') ? Limit.none() : Limit.perMinute(100).by('a'),
          // Shared by everyone, admins included.
          Limit.perMinute(2).by('k'),
        ])
        Route.get('/mixed', () => 'ok').middleware('throttle:mixed')
      },
    })
    expect((await server.request('/mixed')).status).toBe(200)
    expect((await server.request('/mixed')).status).toBe(200)
    // The shared limit is used up for admins too: it is the same limit, on the same counter.
    expect((await server.request('/mixed', { headers: { 'x-admin': '1' } })).status).toBe(429)
  })

  it('fails clearly for a limiter that was never defined', async () => {
    const server = await serve({
      routes: () => Route.get('/x', () => 'ok').middleware('throttle:missing'),
    })
    const response = await server.request('/x', { headers: { accept: 'application/json' } })
    expect(response.status).toBe(500)
  })
})

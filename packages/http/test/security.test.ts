import { describe, expect, it } from 'vitest'
import { HandleCors, InvalidCorsConfigException, Route, SecurityHeaders } from '../src/index.ts'
import { serve } from './helpers.ts'

const DEFAULT_CSP =
  "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'"

describe('security headers', () => {
  it('are added to every response, including errors', async () => {
    const { request } = await serve({ routes: () => Route.get('/', () => 'ok') })
    for (const path of ['/', '/missing']) {
      const response = await request(path, { headers: { accept: 'application/json' } })
      expect(response.headers.get('content-security-policy')).toBe(DEFAULT_CSP)
      expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN')
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
      expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
      expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin')
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
      expect(response.headers.get('strict-transport-security')).toBeNull()
    }
  })

  it('keep a value the route set, and follow config/http.ts', async () => {
    const { request } = await serve({
      config: { http: { headers: { frameOptions: false, referrerPolicy: 'no-referrer' } } },
      routes: () =>
        Route.get('/', ({ response }) =>
          response.header('content-security-policy', "default-src 'none'").send('ok'),
        ),
    })
    const response = await request('/')
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'")
    expect(response.headers.get('x-frame-options')).toBeNull()
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('send HSTS only on HTTPS requests in production', async () => {
    const production = await serve({
      environment: 'production',
      config: { http: { trustProxy: 'loopback' } },
      routes: () => Route.get('/', () => 'ok'),
    })
    const https = await production.raw('/', { headers: { 'x-forwarded-proto': 'https' } })
    expect(https.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains')
    const http = await production.raw('/')
    expect(http.headers['strict-transport-security']).toBeUndefined()

    const local = await serve({
      environment: 'local',
      config: { http: { trustProxy: 'loopback' } },
      routes: () => Route.get('/', () => 'ok'),
    })
    const localHttps = await local.raw('/', { headers: { 'x-forwarded-proto': 'https' } })
    expect(localHttps.headers['strict-transport-security']).toBeUndefined()
  })

  it('can be removed explicitly', async () => {
    const { request } = await serve({
      middleware: (middleware) => middleware.remove(SecurityHeaders),
      routes: () => Route.get('/', () => 'ok'),
    })
    expect((await request('/')).headers.get('x-content-type-options')).toBeNull()
  })
})

describe('CORS', () => {
  const routes = () => {
    Route.get('/api/posts', () => ({ posts: [] }))
    Route.post('/api/posts', () => ({ created: true }))
    Route.get('/page', () => 'page')
  }
  const preflight = (origin: string, method = 'POST', headers = 'content-type, x-token') => ({
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': method,
      'access-control-request-headers': headers,
    },
  })

  it('is closed by default: no origin gets CORS headers', async () => {
    const { raw } = await serve({ routes })
    const response = await raw('/api/posts', preflight('https://evil.example'))
    expect(response.status).toBe(204)
    expect(response.headers['access-control-allow-origin']).toBeUndefined()
    const actual = await raw('/api/posts', { headers: { origin: 'https://evil.example' } })
    expect(actual.status).toBe(200)
    expect(actual.headers['access-control-allow-origin']).toBeUndefined()
    expect(actual.headers.vary).toBe('Origin')
  })

  it('answers preflights and actual requests from allowed origins', async () => {
    const { raw } = await serve({
      config: {
        cors: {
          allowedOrigins: ['https://app.example'],
          allowedOriginsPatterns: [/^https:\/\/[a-z0-9]+\.preview\.example$/],
          exposedHeaders: ['x-total'],
          maxAge: '1h',
          supportsCredentials: true,
        },
      },
      routes,
    })
    const response = await raw('/api/posts', preflight('https://app.example'))
    expect(response.status).toBe(204)
    expect(response.headers).toMatchObject({
      'access-control-allow-origin': 'https://app.example',
      'access-control-allow-methods': 'POST',
      'access-control-allow-headers': 'content-type, x-token',
      'access-control-allow-credentials': 'true',
      'access-control-max-age': '3600',
      vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    })

    const actual = await raw('/api/posts', {
      method: 'POST',
      headers: { origin: 'https://pr42.preview.example' },
    })
    expect(JSON.parse(actual.body)).toEqual({ created: true })
    expect(actual.headers).toMatchObject({
      'access-control-allow-origin': 'https://pr42.preview.example',
      'access-control-allow-credentials': 'true',
      'access-control-expose-headers': 'x-total',
      vary: 'Origin',
    })
  })

  it('limits methods and headers when they are listed', async () => {
    const { raw } = await serve({
      config: {
        cors: {
          allowedOrigins: ['https://app.example'],
          allowedMethods: ['get', 'post'],
          allowedHeaders: ['content-type'],
        },
      },
      routes,
    })
    const response = await raw('/api/posts', preflight('https://app.example', 'DELETE'))
    expect(response.headers['access-control-allow-methods']).toBe('GET, POST')
    expect(response.headers['access-control-allow-headers']).toBe('content-type')
  })

  it('allows any origin with "*" when credentials are off', async () => {
    const { raw } = await serve({ config: { cors: { allowedOrigins: ['*'] } }, routes })
    const actual = await raw('/api/posts', { headers: { origin: 'https://any.example' } })
    expect(actual.headers['access-control-allow-origin']).toBe('*')
    expect(actual.headers.vary).toBeUndefined()
  })

  it('only applies to the configured paths', async () => {
    const { raw } = await serve({ config: { cors: { allowedOrigins: ['*'] } }, routes })
    const page = await raw('/page', { headers: { origin: 'https://any.example' } })
    expect(page.headers['access-control-allow-origin']).toBeUndefined()
    const pagePreflight = await raw('/page', preflight('https://any.example', 'GET'))
    expect(pagePreflight.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('refuses "*" together with credentials at boot', async () => {
    expect(() => new HandleCors({ allowedOrigins: ['*'], supportsCredentials: true })).toThrow(
      InvalidCorsConfigException,
    )
    await expect(
      serve({ config: { cors: { allowedOrigins: ['*'], supportsCredentials: true } }, routes }),
    ).rejects.toThrow(InvalidCorsConfigException)
  })
})

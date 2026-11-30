import { describe, expect, it } from 'vitest'
import {
  MissingRouteParameterException,
  Route,
  RouteNotDefinedException,
  route,
  UrlGenerator,
  url,
} from '../src/index.ts'
import { serve } from './helpers.ts'

const routes = () => {
  Route.get('/posts', () => '').name('posts.index')
  Route.get('/posts/{post}', () => '').name('posts.show')
  Route.get('/posts/{post}/comments/{comment}', () => '').name('comments.show')
  Route.get('/archive/{year?}', () => '').name('archive')
  Route.get('/by-slug/{post:slug}', () => '').name('posts.slug')
  Route.domain('{account}.example.test').group(() => {
    Route.get('/home', () => '').name('account.home')
  })
}

describe('route()', () => {
  it('makes absolute URLs from app.url outside a request', async () => {
    await serve({ routes, config: { app: { url: 'https://app.example.test/' } } })
    expect(route('posts.index')).toBe('https://app.example.test/posts')
    expect(route('posts.show', { post: 5 })).toBe('https://app.example.test/posts/5')
    expect(route('posts.show', 5, { absolute: false })).toBe('/posts/5')
    expect(route('comments.show', [1, 2], { absolute: false })).toBe('/posts/1/comments/2')
    expect(route('posts.index', { page: 2, tags: ['a', 'b'] }, { absolute: false })).toBe(
      '/posts?page=2&tags%5B0%5D=a&tags%5B1%5D=b',
    )
  })

  it('handles optional parameters, encoding, route keys and custom keys', async () => {
    await serve({ routes })
    expect(route('archive', {}, { absolute: false })).toBe('/archive')
    expect(route('archive', { year: 2026 }, { absolute: false })).toBe('/archive/2026')
    expect(route('posts.show', { post: 'a b/c' }, { absolute: false })).toBe('/posts/a%20b%2Fc')
    const model = { id: 9, slug: 'hello-world', getRouteKey: () => 9 }
    expect(route('posts.show', model, { absolute: false })).toBe('/posts/9')
    expect(route('posts.slug', { post: model }, { absolute: false })).toBe('/by-slug/hello-world')
    expect(route('account.home', { account: 'acme' })).toBe('http://acme.example.test/home')
  })

  it('uses http://localhost without app.url', async () => {
    await serve({ routes })
    expect(route('posts.index')).toBe('http://localhost/posts')
    expect(url('/about', { ref: 'nav' })).toBe('http://localhost/about?ref=nav')
    expect(url('https://other.example/x')).toBe('https://other.example/x')
  })

  it('uses the current request inside a request', async () => {
    const { request, url: base } = await serve({
      routes: () => {
        routes()
        Route.get('/where', () => ({
          route: route('posts.show', { post: 1 }),
          current: url().current(),
          full: url().full(),
        }))
      },
    })
    expect(await (await request('/where?x=1')).json()).toEqual({
      route: `${base}/posts/1`,
      current: `${base}/where`,
      full: `${base}/where?x=1`,
    })
  })

  it('explains unknown names and missing parameters', async () => {
    const { app } = await serve({ routes })
    expect(() => route('nope')).toThrow(RouteNotDefinedException)
    expect(() => route('posts.show')).toThrow(MissingRouteParameterException)
    expect(() => app.make(UrlGenerator).route('posts.show')).toThrow(
      'Missing required parameter for [Route: posts.show] [URI: /posts/{post}] [Missing parameter: post].',
    )
  })
})

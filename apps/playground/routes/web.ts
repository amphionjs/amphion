// Routes for browsers. They run in the `web` middleware group.
import { fileURLToPath } from 'node:url'
import { resolve } from '@amphion/core'
import { Route, url } from '@amphion/http'
import GreetingController from '#app/Http/Controllers/GreetingController.ts'
import type User from '#app/Models/User.ts'
import Greeter from '#app/Services/Greeter.ts'
import { html } from '#app/Support/html.ts'
import { page } from '#app/Support/layout.ts'
import '#routes/auth.ts'

// The home page links every page, so a crawler (the OWASP ZAP scan) finds them all.
Route.get('/', (ctx) =>
  page(
    ctx,
    'Home',
    html`<p>${resolve(Greeter).greet()}</p>
<ul>
  <li><a href="/register">Register</a> · <a href="/login">Log in</a> · <a href="/forgot-password">Forgot your password?</a></li>
  <li><a href="/dashboard">Dashboard</a> · <a href="/user/security">Security</a></li>
  <li><a href="/counter">A session counter</a> · <a href="/visits">An encrypted cookie</a></li>
  <li><a href="/api/status">The API</a> · <a href="/api/posts">Posts (JSON)</a></li>
</ul>`,
  ),
).name('home')

// The benchmark target (pnpm bench:http).
Route.get('/hello', () => 'Hello, world').name('hello')

Route.get('/greet/{name}', [GreetingController, 'show']).name('greet').whereAlpha('name')

// An encrypted cookie: the browser stores the count but cannot read or change it.
Route.get('/visits', ({ request, response }) => {
  const visits = (request.cookie<number>('visits') ?? 0) + 1
  response.cookie('visits', visits, { maxAge: '30d' })
  return { visits }
}).name('visits')

// A signed link, valid for a day: changing the user id breaks the signature.
Route.get('/unsubscribe-link/{user}', ({ params }) => ({
  link: url().temporarySignedRoute('unsubscribe', '1d', { user: params.user }),
})).whereNumber('user')

// The session: a counter kept on the server (the database driver), and a reset form that
// needs the CSRF token, like every POST in routes/web.ts.
Route.get('/counter', ({ session }) => ({
  count: session.increment('counter'),
  status: session.get('status', null),
  token: session.token(),
})).name('counter')

Route.post('/counter/reset', ({ session, response }) => {
  session.forget('counter')
  return response.redirect().route('counter').with('status', 'The counter was reset.')
}).name('counter.reset')

// The pages behind the login (routes/auth.ts has the login itself).
Route.get('/dashboard', async (ctx) => {
  const user = (await ctx.auth.user()) as User
  return page(ctx, 'Dashboard', html`<p>Hello, ${user.name}. You are logged in.</p>`)
})
  .name('dashboard')
  .middleware(['auth', 'verified'])

// The stylesheet and the scripts of those pages, as files, so the Content Security Policy allows
// them without 'unsafe-inline'.
const assets: Record<string, string> = {
  'app.css': fileURLToPath(new URL('../resources/assets/app.css', import.meta.url)),
  'passkeys.js': fileURLToPath(new URL('../resources/assets/passkeys.js', import.meta.url)),
  'webauthn.js': fileURLToPath(
    new URL('../dist/bundle/index.umd.min.js', import.meta.resolve('@simplewebauthn/browser')),
  ),
}
Route.get('/assets/{file}', ({ params, response }) => {
  const path = assets[String(params.file)]
  if (path === undefined) return response.status(404).send('Not Found')
  return response.header('cache-control', 'public, max-age=3600').file(path)
}).name('assets')

Route.get('/unsubscribe/{user}', ({ params }) => `User ${params.user} is unsubscribed.`)
  .name('unsubscribe')
  .middleware('signed')

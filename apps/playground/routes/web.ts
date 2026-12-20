// Routes for browsers. They run in the `web` middleware group.
import { app, resolve } from '@amphion/core'
import { Route, url } from '@amphion/http'
import { inertia } from '@amphion/inertia'
import { __ } from '@amphion/translation'
import { v } from '@amphion/validator'
import GreetingController from '#app/Http/Controllers/GreetingController.ts'
import type User from '#app/Models/User.ts'
import Greeter from '#app/Services/Greeter.ts'
import '#routes/auth.ts'

// The home page links every page, so a crawler (the OWASP ZAP scan) finds them all.
Route.get('/', () => inertia('Home', { greeting: resolve(Greeter).greet() })).name('home')

// The language switcher: the choice is kept in the session (app/Http/Middleware/SetLocale.ts).
Route.post('/locale', async ({ request, session, response }) => {
  const { locale } = await request.validate(
    v.object({ locale: v.string().in(app().config.get('app.locales')) }),
  )
  session.put('locale', locale)
  return response.redirect().back()
}).name('locale')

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
  return response.redirect().route('counter').with('status', __('The counter was reset.'))
}).name('counter.reset')

// The pages behind the login (routes/auth.ts has the login itself).
Route.get('/dashboard', async (ctx) => {
  const user = (await ctx.auth.user()) as User
  return inertia('Dashboard', { greeting: __('ui.dashboard.greeting', { name: user.name }) })
})
  .name('dashboard')
  .middleware(['auth', 'verified'])

Route.get('/unsubscribe/{user}', ({ params }) => `User ${params.user} is unsubscribed.`)
  .name('unsubscribe')
  .middleware('signed')

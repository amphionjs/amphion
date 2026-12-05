// Routes for browsers. They run in the `web` middleware group.
import { resolve } from '@amphion/core'
import { Route, url } from '@amphion/http'
import GreetingController from '#app/Http/Controllers/GreetingController.ts'
import Greeter from '#app/Services/Greeter.ts'

Route.get('/', () => resolve(Greeter).greet()).name('home')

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

Route.get('/unsubscribe/{user}', ({ params }) => `User ${params.user} is unsubscribed.`)
  .name('unsubscribe')
  .middleware('signed')

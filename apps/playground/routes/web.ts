// Routes for browsers. They run in the `web` middleware group.
import { resolve } from '@amphion/core'
import { Route } from '@amphion/http'
import GreetingController from '#app/Http/Controllers/GreetingController.ts'
import Greeter from '#app/Services/Greeter.ts'

Route.get('/', () => resolve(Greeter).greet()).name('home')

// The benchmark target (pnpm bench:http).
Route.get('/hello', () => 'Hello, world').name('hello')

Route.get('/greet/{name}', [GreetingController, 'show']).name('greet').whereAlpha('name')

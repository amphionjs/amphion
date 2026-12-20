// Builds the application, like Laravel's bootstrap/app.php. Entry files (server.ts, lyre.ts)
// import it and call `await app.boot()`.
import { Application } from '@amphion/core'
import HandleInertiaRequests from '#app/Http/Middleware/HandleInertiaRequests.ts'
import SetLocale from '#app/Http/Middleware/SetLocale.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({
    web: () => import('#routes/web.ts'),
    api: () => import('#routes/api.ts'),
    health: '/up',
  })
  .withMiddleware((middleware) => {
    // The locale first, so the shared props and the validation messages use it.
    middleware.web({ append: [SetLocale, HandleInertiaRequests] })
  })
  .withExceptions((exceptions) => {
    // API routes answer in JSON even when the client sends no Accept header.
    exceptions.shouldRenderJsonWhen((ctx) => ctx.request.is('api/*') || ctx.request.expectsJson())
  })
  .create()

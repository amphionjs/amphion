// Builds the application, like Laravel's bootstrap/app.php. Entry files (server.ts, lyre.ts)
// import it and call `await app.boot()`.
import { Application } from '@amphion/core'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({
    web: () => import('#routes/web.ts'),
    api: () => import('#routes/api.ts'),
    health: '/up',
  })
  .withExceptions((exceptions) => {
    // API routes answer in JSON even when the client sends no Accept header.
    exceptions.shouldRenderJsonWhen((ctx) => ctx.request.is('api/*') || ctx.request.expectsJson())
  })
  .create()

// Builds the application, like Laravel's bootstrap/app.php. server.ts and lyre.ts import it.
import { Application } from '@amphion/core'
import HandleInertiaRequests from '#app/Http/Middleware/HandleInertiaRequests.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: new URL('..', import.meta.url) })
  .withProviders(providers)
  .withRouting({
    web: () => import('#routes/web.ts'),
    health: '/up',
  })
  .withMiddleware((middleware) => {
    middleware.web({ append: [HandleInertiaRequests] })
  })
  .create()

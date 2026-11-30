// Amphion's HTTP layer in production mode. With `--minimal`, the two global middleware that are
// on by default (HandleCors and SecurityHeaders) are removed, for a like-for-like comparison with
// servers that add no headers.
import { Application } from '@amphion/core'
import { HandleCors, HttpServer, HttpServiceProvider, SecurityHeaders } from '@amphion/http'

const minimal = process.argv.includes('--minimal')
const app = Application.configure({ basePath: new URL('./', import.meta.url) })
  .withProviders([HttpServiceProvider])
  .withEnvironment('production')
  .withRouting({ web: (router) => router.get('/hello', () => 'Hello, world') })
  .withMiddleware((middleware) => {
    if (minimal) middleware.remove(HandleCors, SecurityHeaders)
  })
  .create()
await app.boot()
await app.start()
const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
console.log(`PORT=${port}`)

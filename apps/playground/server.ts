// HTTP entry of the playground: boots the app and serves it with @amphion/http.
import { config } from '@amphion/core'
import { HttpServer } from '@amphion/http'
import app from '#bootstrap/app.ts'

/** Boots the app and returns its HTTP server, not listening yet. */
export async function createPlaygroundServer(): Promise<HttpServer> {
  await app.boot()
  return app.make(HttpServer)
}

if (import.meta.main) {
  const server = await createPlaygroundServer()
  // Start first: it installs the Ctrl+C and SIGTERM handlers, which must be in place before
  // anyone can see that the server is up.
  await app.start()
  const { port } = await server.listen(config('app.port'))
  console.log(`${config('app.name')} listening on http://localhost:${port}`)
}

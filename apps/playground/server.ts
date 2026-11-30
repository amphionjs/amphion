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
  const { port } = await server.listen(config('app.port'))
  console.log(`${config('app.name')} listening on http://localhost:${port}`)
  await app.start()
}

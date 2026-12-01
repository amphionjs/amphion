// HTTP entry: boots the app and serves it. `node lyre.ts serve` runs it and restarts on changes.
import { config } from '@amphion/core'
import { HttpServer } from '@amphion/http'
import app from '#bootstrap/app.ts'

await app.boot()
const server = app.make(HttpServer)
// Start first: it installs the Ctrl+C and SIGTERM handlers that shut the app down cleanly.
await app.start()
const { port } = await server.listen(config('app.port'))
console.log(`${config('app.name')} listening on http://localhost:${port}`)

// Fastify 5 with its defaults.
import Fastify from 'fastify'

const app = Fastify({ logger: false })
app.get('/hello', async () => 'Hello, world')
await app.listen({ port: 0, host: '127.0.0.1' })
const address = app.server.address()
console.log(`PORT=${typeof address === 'object' && address ? address.port : 0}`)

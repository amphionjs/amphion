// AdonisJS 7's HTTP server (@adonisjs/http-server 9), built with AdonisJS's own factories: the
// same setup its test suite uses. No middleware is registered (AdonisJS's default stack is set up
// by its starter kits, not by the server).
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AppFactory } from '@adonisjs/application/factories'
import { ServerFactory } from '@adonisjs/http-server/factories'

const app = new AppFactory().create(new URL('./', import.meta.url))
await app.init()
const server = new ServerFactory().merge({ app }).create()
server.getRouter().get('/hello', () => 'Hello, world')
await server.boot()
const http = createServer((request, response) => server.handle(request, response))
http.listen(0, '127.0.0.1', () => {
  console.log(`PORT=${(http.address() as AddressInfo).port}`)
})

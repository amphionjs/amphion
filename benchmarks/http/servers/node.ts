// The floor: a bare node:http server, no framework.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const http = createServer((request, response) => {
  if (request.url === '/hello') {
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('Hello, world')
    return
  }
  response.writeHead(404).end()
})
http.listen(0, '127.0.0.1', () => {
  console.log(`PORT=${(http.address() as AddressInfo).port}`)
})

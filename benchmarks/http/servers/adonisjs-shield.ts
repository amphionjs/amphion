// AdonisJS 7 with @adonisjs/shield 9, AdonisJS's security package, as its web starter kit uses
// it: the same server as adonisjs.ts plus the Shield middleware, set to send the headers
// Amphion sends by default (a CSP, X-Frame-Options, nosniff). CSRF is off: neither server has
// sessions in this benchmark. HSTS is off, as Amphion sends it only on HTTPS. Shield sets no
// Referrer-Policy or Cross-Origin-* headers, which Amphion adds.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AppFactory } from '@adonisjs/application/factories'
import { ServerFactory } from '@adonisjs/http-server/factories'
import ShieldMiddleware from '@adonisjs/shield/shield_middleware'

const shield = new ShieldMiddleware(
  {
    csp: {
      enabled: true,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        objectSrc: ["'none'"],
      },
      reportOnly: false,
    },
    xFrame: { enabled: true, action: 'SAMEORIGIN' },
    contentTypeSniffing: { enabled: true },
    hsts: { enabled: false, maxAge: '180 days' },
    csrf: { enabled: false },
  } as never,
  undefined as never,
)

/** Shield's middleware, in a class the container can build. */
class Shield {
  handle(ctx: unknown, next: () => Promise<void>): Promise<void> {
    return shield.handle(ctx as never, next)
  }
}

const app = new AppFactory().create(new URL('./', import.meta.url))
await app.init()
const server = new ServerFactory().merge({ app }).create()
server.use([async () => ({ default: Shield })])
server.getRouter().get('/hello', () => 'Hello, world')
await server.boot()
const http = createServer((request, response) => server.handle(request, response))
http.listen(0, '127.0.0.1', () => {
  console.log(`PORT=${(http.address() as AddressInfo).port}`)
})

// Smoke test, run by CI on every supported Node.js version. It proves that Node's type stripping,
// package.json subpath imports (#app/*, #bootstrap/*, #config/*, #routes/*) and workspace
// packages resolved from source all work together with no build step. It checks the Phase 1 exit
// criteria (the app boots, resolves a service with injected dependencies, reads typed config, and
// shuts down cleanly on Ctrl+C), that the encrypter is keyed from APP_KEY, and that the app
// serves its routes through @amphion/http.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { ConfigRepository, config } from '@amphion/core'
import { Encrypter, generateKey, MessageVerifier } from '@amphion/encryption'
import { route } from '@amphion/http'
import { Vite } from '@amphion/vite'
import Greeter from '#app/Services/Greeter.ts'
import app from '#bootstrap/app.ts'
import { createPlaygroundServer } from './server.ts'

// CI has no .env file, so give the app a key. bootstrap/env.ts is first read during app.boot(),
// and the real environment wins over .env. The child process below inherits it.
process.env.APP_KEY ??= generateKey()
// CI has no migrated database either; the cookie driver keeps sessions in the browser.
process.env.SESSION_DRIVER ??= 'cookie'

// 1. Boot, serve the routes, shut down.
const server = await createPlaygroundServer()
// CI runs this without a Vite build: pages are served without their scripts (the greeting is
// still in the page's props). tests/frontend.test.ts builds and checks the real pages.
app.make(Vite).withoutVite()
const { port } = await server.listen(0, '127.0.0.1')
const base = `http://127.0.0.1:${port}`

const home = await fetch(`${base}/`)
assert.equal(home.status, 200)
assert.match(await home.text(), /Hello from Amphion Playground\./)
assert.equal(await (await fetch(`${base}/hello`)).text(), 'Hello, world')
assert.deepEqual(await (await fetch(`${base}/greet/Ann`)).json(), { message: 'Hello, Ann!' })
assert.deepEqual(await (await fetch(`${base}/api/status`)).json(), { status: 'ok' })
assert.equal((await fetch(`${base}/up`)).status, 200)
assert.equal((await fetch(`${base}/greet/123`)).status, 404)
assert.equal(route('greet', { name: 'Ann' }, { absolute: false }), '/greet/Ann')
// types/routes.ts (written by `lyre route:types`) makes route names a compile-time check.
// @ts-expect-error 'greeting' is not a route name.
assert.throws(() => route('greeting'), /E_ROUTE_NOT_DEFINED|not defined/)

// Security headers on every response, an encrypted cookie, and a signed link.
assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
const firstVisit = await fetch(`${base}/visits`)
assert.deepEqual(await firstVisit.json(), { visits: 1 })
const visitsCookie =
  firstVisit.headers
    .getSetCookie()
    .find((line) => line.startsWith('visits='))
    ?.split(';')[0] ?? ''
// The value is encrypted, so it is not the plain count. Compare it whole: the ciphertext is
// random and may itself start with "1" (it did on CI, once in about 64 runs).
assert.match(visitsCookie, /^visits=.{20,}$/)
assert.notEqual(visitsCookie, 'visits=1')
const secondVisit = await fetch(`${base}/visits`, { headers: { cookie: visitsCookie } })
assert.deepEqual(await secondVisit.json(), { visits: 2 })
const { link } = (await (await fetch(`${base}/unsubscribe-link/7`)).json()) as { link: string }
assert.equal(await (await fetch(link)).text(), 'User 7 is unsubscribed.')
assert.equal((await fetch(link.replace('/unsubscribe/7', '/unsubscribe/8'))).status, 403)

// Sessions and CSRF: the session cookie carries the counter, and a POST without the token is
// refused with 419.
const jar = new Map<string, string>()
const browse = async (path: string, init: RequestInit = {}) => {
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
  const response = await fetch(`${base}${path}`, {
    ...init,
    redirect: 'manual',
    headers: { ...(init.headers as Record<string, string>), cookie },
  })
  for (const line of response.headers.getSetCookie()) {
    const [pair = ''] = line.split(';')
    const index = pair.indexOf('=')
    jar.set(pair.slice(0, index), pair.slice(index + 1))
  }
  return response
}
type Counter = { count: number; status: string | null; token: string }
assert.equal(((await (await browse('/counter')).json()) as Counter).count, 1)
const counter = (await (await browse('/counter')).json()) as Counter
assert.equal(counter.count, 2)
assert.match(
  (await fetch(`${base}/counter`)).headers.get('set-cookie') ?? '',
  /playground_session=.*HttpOnly.*SameSite=Lax/i,
)
const form = { 'content-type': 'application/x-www-form-urlencoded' }
assert.equal((await browse('/counter/reset', { method: 'POST', headers: form })).status, 419)
const reset = await browse('/counter/reset', {
  method: 'POST',
  headers: form,
  body: `_token=${counter.token}`,
})
assert.equal(reset.status, 302)
const afterReset = (await (await browse('/counter')).json()) as Counter
assert.deepEqual([afterReset.count, afterReset.status], [1, 'The counter was reset.'])

// 2. A service with an injected dependency, shared as a singleton.
const greeter = app.make(Greeter)
assert.equal(greeter.config, app.make(ConfigRepository))
assert.equal(app.make(Greeter), greeter)

// 3. The encrypter and the verifier are keyed from APP_KEY.
const encrypter = app.make(Encrypter)
assert.deepEqual(encrypter.decrypt(encrypter.encrypt({ id: 1 })), { id: 1 })
assert.deepEqual(new Encrypter({ key: process.env.APP_KEY }).decrypt(encrypter.encrypt('x')), 'x')
const verifier = app.make(MessageVerifier)
assert.equal(
  verifier.unsign(verifier.sign('signed', { purpose: 'smoke' }), { purpose: 'smoke' }),
  'signed',
)

// 4. Typed config: `config('app.port')` is a number at compile time and at runtime.
const configuredPort: number = config('app.port')
assert.equal(typeof configuredPort, 'number')
// @ts-expect-error: a typo in a config path is a compile error.
assert.equal(config('app.prot'), undefined)

await app.terminate()
assert.equal(app.state, 'terminated')
assert.equal(server.listening, false)

// 5. Ctrl+C on a real server process: it must log its shutdown and exit with code 0.
const child = spawn(process.execPath, ['--conditions=amphion-source', 'server.ts'], {
  cwd: import.meta.dirname,
  env: { ...process.env, PORT: '0', APP_ENV: 'local', NODE_ENV: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let output = ''
let signalled = false
child.stderr.on('data', (chunk: Buffer) => {
  output += chunk.toString()
})
const exitCode = await new Promise<number | null>((resolve, reject) => {
  const timeout = setTimeout(() => {
    child.kill('SIGKILL')
    reject(new Error(`The server did not shut down in time. Output:\n${output}`))
  }, 10_000)
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString()
    if (!signalled && output.includes('listening on')) {
      signalled = true
      child.kill('SIGINT')
    }
  })
  child.on('exit', (code) => {
    clearTimeout(timeout)
    resolve(code)
  })
})
assert.match(output, /AppServiceProvider: shut down\./, output)
assert.equal(exitCode, 0, output)

console.log(`Playground smoke test passed on Node.js ${process.version}.`)

// Compares GET /hello across Amphion, AdonisJS, Fastify and bare node:http (Phase 2 exit
// criterion: Amphion within 20% of AdonisJS). Each server runs in its own process, one after
// another, so they never compete for the CPU with each other; autocannon runs in this process.
//
// Usage: pnpm bench:http [--duration 10] [--connections 100] [--warmup 3] [--only amphion,adonisjs]
import { type ChildProcess, spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import autocannon from 'autocannon'

const { values } = parseArgs({
  options: {
    duration: { type: 'string', default: '10' },
    connections: { type: 'string', default: '100' },
    warmup: { type: 'string', default: '3' },
    only: { type: 'string' },
  },
})

interface Target {
  name: string
  script: string
  args?: string[]
}

const targets: Target[] = [
  { name: 'node:http', script: 'node.ts' },
  { name: 'Fastify', script: 'fastify.ts' },
  { name: 'AdonisJS', script: 'adonisjs.ts' },
  { name: 'AdonisJS + Shield', script: 'adonisjs-shield.ts' },
  { name: 'Amphion', script: 'amphion.ts' },
  { name: 'Amphion (minimal)', script: 'amphion.ts', args: ['--minimal'] },
].filter(
  (target) =>
    !values.only ||
    values.only.split(',').some((name) => target.name.toLowerCase().startsWith(name)),
)

interface Result {
  name: string
  requests: number
  latency: number
  p99: number
}

function start(target: Target): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(
    process.execPath,
    [
      '--conditions=amphion-source',
      new URL(`./servers/${target.script}`, import.meta.url).pathname,
      ...(target.args ?? []),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, NODE_ENV: 'production' } },
  )
  return new Promise((resolve, reject) => {
    let output = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      const match = /PORT=(\d+)/.exec(output)
      if (match) resolve({ child, port: Number(match[1]) })
    })
    child.once('exit', (code) => reject(new Error(`${target.name} exited with code ${code}`)))
  })
}

async function load(port: number, seconds: number): Promise<autocannon.Result> {
  return autocannon({
    url: `http://127.0.0.1:${port}/hello`,
    connections: Number(values.connections),
    duration: seconds,
  })
}

const results: Result[] = []
for (const target of targets) {
  const { child, port } = await start(target)
  try {
    const check = await fetch(`http://127.0.0.1:${port}/hello`)
    if ((await check.text()) !== 'Hello, world') throw new Error(`${target.name} answered wrongly`)
    await load(port, Number(values.warmup))
    const result = await load(port, Number(values.duration))
    if (result.errors > 0 || result.non2xx > 0) {
      throw new Error(`${target.name}: ${result.errors} errors, ${result.non2xx} non-2xx responses`)
    }
    results.push({
      name: target.name,
      requests: Math.round(result.requests.average),
      latency: result.latency.average,
      p99: result.latency.p99,
    })
    console.log(`${target.name}: ${Math.round(result.requests.average)} req/s`)
  } finally {
    child.kill('SIGTERM')
  }
}

const adonis = results.find((result) => result.name === 'AdonisJS')?.requests
console.log(
  `\nGET /hello on Node.js ${process.version}, ${values.connections} connections, ${values.duration} s each\n`,
)
console.table(
  results.map((result) => ({
    server: result.name,
    'req/s': result.requests,
    'latency avg (ms)': result.latency,
    'latency p99 (ms)': result.p99,
    'vs AdonisJS': adonis ? `${Math.round((result.requests / adonis) * 100)}%` : '',
  })),
)

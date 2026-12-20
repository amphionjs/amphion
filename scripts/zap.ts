/**
 * OWASP ZAP baseline scan of the playground, the exit criterion of Phase 5: no high-risk alert.
 *
 *   pnpm security:zap
 *
 * Starts the playground in production mode on a fresh SQLite database, runs ZAP's baseline scan
 * (a spider plus passive checks; it never attacks) in Docker, and fails when ZAP reports a
 * high-risk alert. Lower risks are listed but do not fail. `.zap/rules.tsv` lists the rules
 * turned off, each with its reason. The reports go to `.zap/report.html` and `.zap/report.json`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const playground = join(root, 'apps', 'playground')
const work = join(root, '.zap')
const output = join(playground, '.lyre-tmp', 'zap')
const port = Number(process.env.ZAP_PORT ?? 3999)
const target = `http://localhost:${port}`
/** ZAP 2.17.1, pinned by digest. Update both together. */
const IMAGE =
  'ghcr.io/zaproxy/zaproxy:2.17.1@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c'

const env = {
  ...process.env,
  APP_ENV: 'production',
  APP_DEBUG: 'false',
  APP_URL: target,
  APP_KEY: `base64:${randomBytes(32).toString('base64')}`,
  PORT: String(port),
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: join(output, 'database.sqlite'),
  SESSION_DRIVER: 'database',
}

function run(command: string, args: string[], cwd = root): void {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed.`)
}

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${url} did not answer.`)
}

interface Alert {
  name: string
  riskcode: string
  riskdesc: string
  pluginid: string
  count?: string
  instances?: { uri: string }[]
}

rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
// ZAP runs as the image's own user (uid 1000), as in ZAP's GitHub Action: the folder it writes
// its reports to must be writable by it, whatever the host user (GitHub's runners use 1001).
chmodSync(output, 0o777)
copyFileSync(join(work, 'rules.tsv'), join(output, 'rules.tsv'))

// The production pages: Vite's build (public/build) and the SSR bundle (bootstrap/ssr).
run('pnpm', ['--filter', 'playground', 'build'])
run(process.execPath, ['--conditions=amphion-source', 'lyre.ts', 'migrate', '--force'], playground)
const server = spawn(process.execPath, ['--conditions=amphion-source', 'server.ts'], {
  cwd: playground,
  env,
  stdio: ['ignore', 'inherit', 'inherit'],
})

let failed = false
try {
  await waitFor(`${target}/up`)
  // -I: warnings do not fail ZAP's own exit code; this script decides, on the risk of each
  // alert. ZAP exits 1 when a rule set to FAIL in rules.tsv triggers, 2 for warnings, 3 when it
  // could not scan.
  const scan = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--network=host',
      '-v',
      `${output}:/zap/wrk:rw`,
      IMAGE,
      'zap-baseline.py',
      '-t',
      target,
      '-c',
      'rules.tsv',
      '-J',
      'report.json',
      '-r',
      'report.html',
      '-I',
    ],
    { stdio: 'inherit' },
  )
  const reportPath = join(output, 'report.json')
  if (!existsSync(reportPath))
    throw new Error(`ZAP exited with ${scan.status} and wrote no report.`)
  // Keep the reports first, so a failing run still has them.
  for (const file of ['report.json', 'report.html']) {
    if (existsSync(join(output, file))) copyFileSync(join(output, file), join(work, file))
  }

  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
    site: { alerts: Alert[] }[]
  }
  const alerts = report.site.flatMap((site) => site.alerts)
  const high = alerts.filter((alert) => Number(alert.riskcode) >= 3)
  const lines = [
    '## OWASP ZAP baseline scan',
    '',
    `${alerts.length} alert type(s), ${high.length} high risk.`,
    '',
    '| Risk | Alert | Rule | Instances |',
    '| --- | --- | --- | --- |',
    ...alerts.map(
      (alert) =>
        `| ${alert.riskdesc} | ${alert.name} | ${alert.pluginid} | ${alert.count ?? alert.instances?.length ?? ''} |`,
    ),
  ]
  console.log(`\n${lines.join('\n')}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`)
  }
  if (high.length > 0) {
    failed = true
    console.error(`High-risk alerts: ${high.map((alert) => alert.name).join(', ')}`)
  }
  if (scan.status === 1) {
    failed = true
    console.error('A rule set to FAIL in .zap/rules.tsv triggered.')
  }
  if (scan.status !== null && scan.status >= 3) {
    throw new Error(`ZAP exited with ${scan.status}: the scan did not complete.`)
  }
} finally {
  server.kill()
}
process.exitCode = failed ? 1 : 0

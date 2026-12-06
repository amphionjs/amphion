/**
 * Deprecates every version of each released package older than the one in its package.json.
 *
 * Until 1.0, only the latest Amphion release is supported, so each release deprecates all the
 * versions before it (decided 6 December 2026). Run it after the new versions are approved and
 * public. npm then shows a warning to anyone who installs an older version.
 *
 * Each package is one request to npm, which asks for 2FA. Pass `--otp=123456` (a code from your
 * authenticator app) to answer in the terminal instead of the browser; when the code expires,
 * npm asks for the next one. Packages with nothing left to deprecate are skipped, so a second
 * run only does what the first did not.
 *
 * Usage: node scripts/deprecate-previous.ts [--dry-run] [--otp=123456]
 */
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Manifest {
  name: string
  version: string
  private?: boolean
}

interface Packument {
  versions: Record<string, { deprecated?: string }>
}

const root = join(import.meta.dirname, '..')
const dryRun = process.argv.includes('--dry-run')
const otp = process.argv.find((arg) => arg.startsWith('--otp='))

/** Compares two versions (`1.2.3`, `0.0.0-stage`): negative when `a` is older. */
function compareVersions(a: string, b: string): number {
  const [mainA = '', preA] = a.split('-', 2)
  const [mainB = '', preB] = b.split('-', 2)
  const partsA = mainA.split('.').map(Number)
  const partsB = mainB.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0)
    if (diff !== 0) return diff
  }
  // A prerelease comes before its release: 0.0.0-stage < 0.0.0.
  if (preA === undefined) return preB === undefined ? 0 : 1
  if (preB === undefined) return -1
  return preA < preB ? -1 : preA > preB ? 1 : 0
}

function releasedPackages(): Manifest[] {
  const packagesDir = join(root, 'packages')
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(
      (entry) =>
        JSON.parse(readFileSync(join(packagesDir, entry.name, 'package.json'), 'utf8')) as Manifest,
    )
    .filter((manifest) => !manifest.private)
}

async function packument(name: string): Promise<Packument | undefined> {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`)
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`npm answered ${response.status} for ${name}`)
  return (await response.json()) as Packument
}

let failed = 0
for (const { name, version } of releasedPackages()) {
  const data = await packument(name)
  if (data?.versions[version] === undefined) {
    console.log(`${name}: ${version} is not on npm yet, skipped (deprecate after it is approved)`)
    continue
  }
  const pending = Object.keys(data.versions).filter(
    (v) => compareVersions(v, version) < 0 && !data.versions[v]?.deprecated,
  )
  if (pending.length === 0) {
    console.log(`${name}: nothing to deprecate`)
    continue
  }
  const message = `Amphion is alpha: only the latest version is supported until 1.0. Install ${name}@latest`
  console.log(`${name}: deprecating ${pending.join(', ')}`)
  if (dryRun) continue
  const args = ['deprecate', `${name}@<${version}`, message, ...(otp ? [otp] : [])]
  const result = spawnSync('npm', args, { stdio: 'inherit' })
  if (result.status !== 0) failed++
}

if (failed > 0) {
  console.error(`${failed} package(s) failed; run the script again to retry them.`)
  process.exitCode = 1
}

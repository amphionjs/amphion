/**
 * Repository conventions. These checks keep every package in packages/ consistent and enforce
 * the layer rule: a package depends only on packages in its own layer or a lower one.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { layerRank, PACKAGE_LAYERS } from '../../scripts/layers.ts'

const root = join(import.meta.dirname, '..', '..')
const packagesDir = join(root, 'packages')
const REPO_URL = 'git+https://github.com/amphionjs/amphion.git'

interface Manifest {
  name: string
  version: string
  private?: boolean
  type?: string
  license?: string
  engines?: { node?: string }
  files?: string[]
  exports?: Record<string, Record<string, string>>
  scripts?: Record<string, string>
  repository?: { type?: string; url?: string; directory?: string }
  publishConfig?: { access?: string; exports?: Record<string, Record<string, string>> }
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

/** Folders of data, not code, that a package ships beside dist/ and src/, and why. */
const DATA_FOLDERS: Record<string, string[]> = {
  // The English messages, read at runtime and copied by `lyre lang:publish`.
  translation: ['lang'],
}

const folders = readdirSync(packagesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

const manifests = new Map<string, Manifest>(
  folders.map((folder) => [
    folder,
    JSON.parse(readFileSync(join(packagesDir, folder, 'package.json'), 'utf8')) as Manifest,
  ]),
)

const folderByName = new Map([...manifests].map(([folder, manifest]) => [manifest.name, folder]))

/** Folder names of the internal packages that a package depends on, in any dependency field. */
function internalDeps(manifest: Manifest): string[] {
  const all = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  }
  return Object.keys(all)
    .map((name) => folderByName.get(name))
    .filter((folder): folder is string => folder !== undefined)
}

describe('package layers', () => {
  it('lists every package folder in scripts/layers.ts', () => {
    const missing = folders.filter((folder) => !(folder in PACKAGE_LAYERS))
    expect(missing, 'add these to PACKAGE_LAYERS in scripts/layers.ts').toEqual([])
  })

  it('has no stale entries in scripts/layers.ts', () => {
    const stale = Object.keys(PACKAGE_LAYERS).filter((name) => !folders.includes(name))
    expect(stale, 'remove these from PACKAGE_LAYERS or create the package').toEqual([])
  })

  it('has no dependency cycles between packages', () => {
    const state = new Map<string, 'visiting' | 'done'>()
    const visit = (folder: string, path: string[]): void => {
      if (state.get(folder) === 'done') return
      if (state.get(folder) === 'visiting') {
        throw new Error(`Dependency cycle: ${[...path, folder].join(' -> ')}`)
      }
      state.set(folder, 'visiting')
      const manifest = manifests.get(folder)
      if (manifest) {
        for (const dep of internalDeps(manifest)) visit(dep, [...path, folder])
      }
      state.set(folder, 'done')
    }
    for (const folder of folders) visit(folder, [])
  })
})

describe.each(folders)('packages/%s', (folder) => {
  const manifest = manifests.get(folder) as Manifest
  const isInstaller = folder === 'create-amphion'

  it('is named after its folder', () => {
    expect(manifest.name).toBe(isInstaller ? 'create-amphion' : `@amphion/${folder}`)
  })

  it('is an ES module for Node.js 24 or newer, MIT licensed', () => {
    expect(manifest.type).toBe('module')
    expect(manifest.engines?.node).toBe('>=24')
    expect(manifest.license).toBe('MIT')
  })

  it('points to its folder in the amphionjs/amphion repository', () => {
    expect(manifest.repository?.url).toBe(REPO_URL)
    expect(manifest.repository?.directory).toBe(`packages/${folder}`)
  })

  it('depends on internal packages through the workspace, never on a higher layer', () => {
    const layer = PACKAGE_LAYERS[folder]
    expect(layer).toBeDefined()
    const all = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
      ...manifest.optionalDependencies,
    }
    for (const [name, range] of Object.entries(all)) {
      if (!name.startsWith('@amphion/')) continue
      const depFolder = folderByName.get(name)
      expect(depFolder, `${name} is not a package in packages/`).toBeDefined()
      expect(range, `${name} must use a workspace: range`).toMatch(/^workspace:/)
      const depLayer = PACKAGE_LAYERS[depFolder as string]
      if (layer && depLayer) {
        expect(
          layerRank(depLayer),
          `${folder} (${layer}) must not depend on ${depFolder} (${depLayer})`,
        ).toBeLessThanOrEqual(layerRank(layer))
      }
    }
  })

  if (isInstaller) return

  it('ships compiled output from dist/ and its TypeScript source from src/', () => {
    // src/ makes the source maps work: go to definition and stack traces reach the real code.
    expect(manifest.files).toEqual(['dist', 'src', ...(DATA_FOLDERS[folder] ?? [])])
    expect(manifest.scripts?.build).toBe('tsc -p tsconfig.build.json')
    expect(manifest.scripts?.typecheck).toBe('tsc --noEmit')
    expect(existsSync(join(packagesDir, folder, 'src', 'index.ts'))).toBe(true)
  })

  it('resolves to source in the workspace and to dist when published', () => {
    expect(manifest.exports?.['.']).toEqual({
      'amphion-source': './src/index.ts',
      types: './dist/index.d.ts',
      default: './dist/index.js',
    })
    expect(manifest.publishConfig?.access).toBe('public')
    const published = manifest.publishConfig?.exports ?? {}
    for (const [subpath, conditions] of Object.entries(manifest.exports ?? {})) {
      const { 'amphion-source': _source, ...rest } = conditions
      expect(published[subpath], `publishConfig.exports["${subpath}"]`).toEqual(rest)
    }
  })

  it('stays private until it is released (version 0.0.0 means unreleased)', () => {
    if (manifest.version === '0.0.0') expect(manifest.private).toBe(true)
  })

  it("names its current version in the README's status line, which npm shows", () => {
    // npm shows the README of the published version, and only a release can change it. So a
    // version bump must update the status line: `> **Status: alpha (v0.2).** ...`.
    if (manifest.private) return
    const readme = readFileSync(join(packagesDir, folder, 'README.md'), 'utf8')
    const [major, minor] = (manifest.version ?? '').split('.')
    const status = /^> \*\*Status:[^\n]*$/m.exec(readme)?.[0] ?? ''
    expect(status, `packages/${folder}/README.md has no "> **Status: ..." line`).not.toBe('')
    expect(
      status,
      `packages/${folder}/README.md: update the status line for v${major}.${minor}`,
    ).toContain(`(v${major}.${minor})`)
  })
})

describe('release order', () => {
  it('releases no framework package while a released one depends on an unreleased one', () => {
    // The @amphion/* packages are a Changesets fixed group, so one changeset bumps them all. If
    // a released package (orm) depends on a private one (hash), that release would publish a
    // package whose dependency is not on npm. Release them together instead: write the
    // changesets in the release that makes the private packages public.
    const byName = new Map([...manifests.values()].map((manifest) => [manifest.name, manifest]))
    const blocked = [...manifests.values()]
      .filter((manifest) => !manifest.private)
      .flatMap((manifest) =>
        Object.keys(manifest.dependencies ?? {})
          .filter((dep) => byName.get(dep)?.private === true)
          .map((dep) => `${manifest.name} -> ${dep}`),
      )
    if (blocked.length === 0) return
    const changesetDir = join(root, '.changeset')
    const pending = readdirSync(changesetDir)
      .filter((file) => file.endsWith('.md') && file !== 'README.md')
      .filter((file) => /^["']?@amphion\//m.test(readFileSync(join(changesetDir, file), 'utf8')))
    expect(pending, `unreleased dependencies: ${blocked.join(', ')}`).toEqual([])
  })
})

/**
 * AdonisJS is Amphion's rival, so no package may depend on a library from its ecosystem, even
 * indirectly (decided 6 December 2026; plan §9a). `benchmarks/` may still use them, as the
 * comparison. Extend the list when its authors publish under a new name.
 */
const RIVAL =
  /^(@adonisjs\/|@vinejs\/|@poppinss\/|@japa\/|@julr\/|@boringnode\/|@tuyau\/|@bentocache\/|edge\.js$|edge-(error|lexer|parser|supercharged|stacks)$|youch(-|$)|flydrive$|bentocache$|tuyau$)/

/** Where Node would find package `name` from `from`, or undefined. */
function findPackage(from: string, name: string): string | undefined {
  let dir = from
  for (;;) {
    if (!dir.endsWith(`${sep}node_modules`)) {
      const candidate = join(dir, 'node_modules', name)
      if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    }
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/** Every package `dir` needs at run time (dependencies, optional and peer), with the path to it. */
function runtimeTree(
  dir: string,
  seen = new Map<string, string>(),
  trail = '',
): Map<string, string> {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  const deps = {
    ...manifest.dependencies,
    ...manifest.optionalDependencies,
    ...manifest.peerDependencies,
  }
  for (const name of Object.keys(deps)) {
    const path = `${trail}${trail ? ' > ' : ''}${name}`
    const found = findPackage(dir, name)
    if (found === undefined || seen.has(found)) continue
    seen.set(found, path)
    runtimeTree(found, seen, path)
  }
  return seen
}

describe('no rival dependencies', () => {
  it('keeps the AdonisJS ecosystem out of every package and the app template', () => {
    const offending: string[] = []
    for (const folder of folders) {
      for (const path of runtimeTree(join(packagesDir, folder)).values()) {
        if (path.split(' > ').some((name) => RIVAL.test(name))) offending.push(`${folder}: ${path}`)
      }
    }
    const template = join(packagesDir, 'create-amphion', 'template', 'package.json')
    const templateDeps = JSON.parse(readFileSync(template, 'utf8')) as Manifest
    for (const name of Object.keys({
      ...templateDeps.dependencies,
      ...templateDeps.devDependencies,
    })) {
      if (RIVAL.test(name)) offending.push(`create-amphion template: ${name}`)
    }
    expect(offending).toEqual([])
  })

  it('recognises the rival packages', () => {
    for (const name of [
      '@vinejs/vine',
      'youch',
      'youch-core',
      '@poppinss/utils',
      'edge.js',
      '@adonisjs/core',
    ]) {
      expect(RIVAL.test(name), name).toBe(true)
    }
    for (const name of ['edge-runtime', 'vite', 'zod', 'knex'])
      expect(RIVAL.test(name), name).toBe(false)
  })
})

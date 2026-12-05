#!/usr/bin/env node
// create-amphion: creates a new Amphion app from the template next to this file.
// Usage: npm create amphion@latest my-app
import { randomBytes } from 'node:crypto'
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs, styleText } from 'node:util'

const { positionals } = parseArgs({ allowPositionals: true, strict: false })
const name = positionals[0] ?? 'my-amphion-app'

// Only allow simple folder names, so the tool can never write outside the current directory.
if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name.includes('..')) {
  console.error(
    styleText(
      'red',
      `Invalid project name "${name}". Use letters, numbers, ".", "-" and "_" only.`,
    ),
  )
  process.exit(1)
}

const root = resolve(process.cwd(), name)
if (existsSync(root) && readdirSync(root).length > 0) {
  console.error(styleText('red', `The folder "${name}" already exists and is not empty.`))
  process.exit(1)
}

// Copy the template. npm leaves .gitignore out of published packages, so dotfiles are stored
// with a leading underscore and renamed here.
cpSync(new URL('./template', import.meta.url), root, { recursive: true })
renameSync(join(root, '_gitignore'), join(root, '.gitignore'))
renameSync(join(root, '_env.example'), join(root, '.env.example'))

// pnpm-workspace.yaml lets pnpm run argon2's install script. Inside an existing pnpm workspace
// (a monorepo), a second one would split the app off from it: leave it out and say what to add.
let parentWorkspace
for (let dir = dirname(root); ; dir = dirname(dir)) {
  if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    parentWorkspace = join(dir, 'pnpm-workspace.yaml')
    break
  }
  if (dirname(dir) === dir) break
}
if (parentWorkspace !== undefined) rmSync(join(root, 'pnpm-workspace.yaml'))

const manifestPath = join(root, 'package.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
manifest.name = name.toLowerCase()
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

// .env with a fresh APP_KEY (32 random bytes, Laravel's format), readable by its owner only.
// `node lyre.ts key:generate` makes a new one later.
const key = `base64:${randomBytes(32).toString('base64')}`
const env = readFileSync(join(root, '.env.example'), 'utf8').replace(
  /^APP_KEY=.*$/m,
  `APP_KEY=${key}`,
)
writeFileSync(join(root, '.env'), env, { mode: 0o600 })

// Suggest commands for the package manager that ran us (npm, pnpm, yarn or bun).
const agent = process.env.npm_config_user_agent ?? ''
const pm = ['pnpm', 'yarn', 'bun'].find((candidate) => agent.startsWith(candidate)) ?? 'npm'
const run = pm === 'npm' ? 'npm run' : pm

console.log(styleText('green', `\nCreated ${name}, an Amphion app.`))
console.log(`\nNext steps:\n  cd ${name}\n  ${pm} install\n  node lyre.ts migrate\n  ${run} dev`)
console.log(`\nThen open http://localhost:3000 and run ${styleText('cyan', 'node lyre.ts list')}.`)
if (parentWorkspace !== undefined) {
  console.log(
    `\nThis folder is inside a pnpm workspace. Allow argon2's build there (${parentWorkspace}):\n  allowBuilds:\n    argon2: true`,
  )
}
console.log('Docs: https://github.com/amphionjs/amphion/tree/master/docs/guide\n')

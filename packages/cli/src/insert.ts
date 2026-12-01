// Small, safe edits to app files that generators keep up to date: the provider list in
// bootstrap/providers.ts and the ConfigRegistry augmentation in types/config.ts. Each function
// returns the new source, the same source when the entry is already there, or undefined when
// the file does not have the expected shape (the caller then prints what to add by hand).

/**
 * Adds an import among the existing ones, keeping them sorted the way Biome's organize-imports
 * does for imports of the same kind (`#app/...` after `#app/...`): before the first import of
 * that kind whose source sorts after it, otherwise after the last import. Skips it if present.
 */
export function addImport(source: string, statement: string): string {
  if (source.includes(statement)) return source
  const imports = [...source.matchAll(/^import\b[^;]*?from\s+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm)]
  const last = imports.at(-1)
  if (last === undefined) {
    // Keep leading comment lines (a file header) above the import.
    const header = /^(?:\/\/.*\n)*/.exec(source)?.[0] ?? ''
    return `${header}${statement}\n\n${source.slice(header.length)}`
  }
  const target = /from\s+['"]([^'"]+)['"]/.exec(statement)?.[1] ?? ''
  const kind = (path: string) => (path.startsWith('#') ? '#' : path.startsWith('.') ? '.' : '@')
  const before = imports.find(
    (match) => kind(match[1] ?? '') === kind(target) && (match[1] ?? '') > target,
  )
  if (before !== undefined) {
    const at = before.index ?? 0
    return `${source.slice(0, at)}${statement}\n${source.slice(at)}`
  }
  const end = (last.index ?? 0) + last[0].length
  return `${source.slice(0, end)}\n${statement}${source.slice(end)}`
}

/**
 * Adds a provider to the `export default [ ... ]` list in `bootstrap/providers.ts`, with its
 * import.
 */
export function addProvider(
  source: string,
  className: string,
  importPath: string,
): string | undefined {
  const list = /export\s+default\s+\[([\s\S]*?)\]/.exec(source)
  if (list === null) return undefined
  const body = list[1] ?? ''
  if (new RegExp(`(^|[\\s,\\[])${className}\\s*(,|$)`, 'm').test(body)) {
    return source.includes(`import ${className} `)
      ? source
      : addImport(source, importLine(className, importPath))
  }
  const start = (list.index ?? 0) + list[0].indexOf('[') + 1
  const end = start + body.length
  const trimmed = body.trimEnd()
  let next: string
  if (trimmed.trim() === '') next = `\n  ${className},\n`
  else if (body.includes('\n')) {
    next = `${trimmed}${trimmed.endsWith(',') ? '' : ','}\n  ${className},\n`
  } else next = `${trimmed}${trimmed.endsWith(',') ? '' : ','} ${className}`
  const updated = source.slice(0, start) + next + source.slice(end)
  return addImport(updated, importLine(className, importPath))
}

function importLine(className: string, importPath: string): string {
  return `import ${className} from '${importPath}'`
}

/**
 * Adds a config file to the `ConfigRegistry` augmentation in `types/config.ts`:
 * `import type mail from '#config/mail.ts'` and `mail: typeof mail`.
 */
export function addConfigType(source: string, key: string, identifier: string): string | undefined {
  const property = /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`
  const statement = `import type ${identifier} from '#config/${key}.ts'`
  const empty = /^([ \t]*)interface\s+ConfigRegistry\s*\{\s*\}/m.exec(source)
  if (empty !== null) {
    const indent = empty[1] ?? ''
    const replaced = `${empty[0].slice(0, empty[0].indexOf('{') + 1)}\n${indent}  ${property}: typeof ${identifier}\n${indent}}`
    const updated =
      source.slice(0, empty.index) + replaced + source.slice(empty.index + empty[0].length)
    return addImport(updated, statement)
  }
  const block = /interface\s+ConfigRegistry\s*\{([\s\S]*?)\n([ \t]*)\}/.exec(source)
  if (block === null) return undefined
  const body = block[1] ?? ''
  if (new RegExp(`^\\s*${escapeRegExp(property)}\\s*:`, 'm').test(body)) {
    return addImport(source, statement)
  }
  const closingIndent = block[2] ?? ''
  const member = /\n([ \t]+)\S/.exec(body)?.[1] ?? `${closingIndent}  `
  // The end of the body: before the "\n", the indent and the closing brace.
  const insertAt = (block.index ?? 0) + block[0].length - closingIndent.length - 2
  const updated = `${source.slice(0, insertAt)}\n${member}${property}: typeof ${identifier}${source.slice(insertAt)}`
  return addImport(updated, statement)
}

/** A new `types/config.ts` with one entry. */
export function configTypesFile(key: string, identifier: string): string {
  const property = /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`
  return `// Types \`config('app.name')\` and friends. Add one line per file in config/.
import type ${identifier} from '#config/${key}.ts'

declare module '@amphion/core' {
  interface ConfigRegistry {
    ${property}: typeof ${identifier}
  }
}
`
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

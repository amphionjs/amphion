import { readFile } from 'node:fs/promises'
import { STATUS_CODES } from 'node:http'
import { isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { HttpContext } from '../context.ts'
import { redact, SECRET_KEY } from '../support/redact.ts'

/** One line of a V8 stack trace. */
export interface StackFrame {
  /** The function, when V8 names one. */
  readonly fn: string | undefined
  /** The file path (a `node:` id for Node's own code). */
  readonly file: string
  readonly line: number
  readonly column: number
  /** True for the app's own code: not Node's and not in `node_modules`. */
  readonly app: boolean
}

/** What the page shows about the app. */
export interface DebugPageApp {
  readonly environment: string
  readonly basePath: string
}

const FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/
const CONTEXT_LINES = 8
const EXPANDED_FRAMES = 10
const MAX_DEPTH = 5

/** Parses an error's `stack` into frames. Lines that are not frames are skipped. */
export function parseStack(stack: string | undefined): StackFrame[] {
  const frames: StackFrame[] = []
  for (const line of (stack ?? '').split('\n')) {
    const match = FRAME.exec(line)
    if (!match) continue
    let file = match[2] as string
    if (file.startsWith('file://')) file = fileURLToPath(file)
    const fn = match[1]?.replace(/^async /, '')
    frames.push({
      fn: fn === undefined || fn === '' ? undefined : fn,
      file,
      line: Number(match[3]),
      column: Number(match[4]),
      app: isAbsolute(file) && !file.split(sep).includes('node_modules'),
    })
  }
  return frames
}

/**
 * A copy of a value with the values of secret-looking keys replaced by `[redacted]`, at any
 * depth: query strings and route parameters can be nested (`user[password]=…`).
 */
export function redactDeep(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value
  if (depth >= 8) return '[nested]'
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1))
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    result[key] = SECRET_KEY.test(key) ? '[redacted]' : redactDeep(item, depth + 1)
  }
  return result
}

/** The URL with the values of secret-looking query parameters redacted. */
function safeUrl(url: string): string {
  if (!URL.canParse(url)) return url
  const parsed = new URL(url)
  for (const key of [...parsed.searchParams.keys()]) {
    // `user[password]` is checked by each of its parts.
    if (key.split(/[[\]]+/).some((part) => SECRET_KEY.test(part))) {
      parsed.searchParams.set(key, '[redacted]')
    }
  }
  return parsed.toString()
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ENTITIES[char] as string)
}

let amphionVersion: string | undefined
async function version(): Promise<string> {
  if (amphionVersion !== undefined) return amphionVersion
  try {
    const text = await readFile(new URL('../../package.json', import.meta.url), 'utf8')
    amphionVersion = String((JSON.parse(text) as { version?: unknown }).version ?? 'unknown')
  } catch {
    amphionVersion = 'unknown'
  }
  return amphionVersion
}

interface Snippet {
  readonly start: number
  readonly lines: readonly string[]
}

async function snippet(
  frame: StackFrame,
  files: Map<string, string[] | undefined>,
): Promise<Snippet | undefined> {
  if (!files.has(frame.file)) {
    try {
      files.set(frame.file, (await readFile(frame.file, 'utf8')).split(/\r?\n/))
    } catch {
      files.set(frame.file, undefined)
    }
  }
  const source = files.get(frame.file)
  if (source === undefined) return undefined
  const start = Math.max(1, frame.line - CONTEXT_LINES)
  const end = Math.min(source.length, frame.line + CONTEXT_LINES)
  return { start, lines: source.slice(start - 1, end) }
}

function shortPath(file: string, basePath: string): string {
  const path = relative(basePath, file)
  return path === '' || path.startsWith('..') ? file : path
}

interface ErrorInfo {
  readonly name: string
  readonly message: string
  readonly code: string | undefined
  readonly help: string | undefined
  readonly frames: readonly StackFrame[]
}

function infoOf(error: unknown): ErrorInfo {
  if (!(error instanceof Error)) {
    return {
      name: typeof error,
      message: String(error),
      code: undefined,
      help: undefined,
      frames: [],
    }
  }
  const code = (error as { code?: unknown }).code
  const help = (error as { help?: unknown }).help
  return {
    name: error.name || error.constructor.name,
    message: error.message,
    code: typeof code === 'string' ? code : undefined,
    help: typeof help === 'string' ? help : undefined,
    frames: parseStack(error.stack),
  }
}

function causes(error: unknown): ErrorInfo[] {
  const list: ErrorInfo[] = []
  let current = error instanceof Error ? error.cause : undefined
  while (current !== undefined && list.length < MAX_DEPTH) {
    list.push(infoOf(current))
    current = current instanceof Error ? current.cause : undefined
  }
  return list
}

function table(rows: Record<string, unknown>): string {
  const entries = Object.entries(rows)
  if (entries.length === 0) return '<p class="muted">None</p>'
  const body = entries
    .map(
      ([key, value]) =>
        `<tr><th>${escapeHtml(key)}</th><td><code>${escapeHtml(
          typeof value === 'string' ? value : JSON.stringify(value),
        )}</code></td></tr>`,
    )
    .join('')
  return `<table>${body}</table>`
}

function flatHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) result[key] = Array.isArray(value) ? value.join(', ') : value
  }
  return result
}

function stringRecord(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    result[key] =
      value !== null && typeof value === 'object' && 'id' in value
        ? `${value.constructor.name} #${String((value as { id: unknown }).id)}`
        : value
  }
  return result
}

async function framesHtml(
  frames: readonly StackFrame[],
  basePath: string,
  files: Map<string, string[] | undefined>,
): Promise<string> {
  const parts: string[] = []
  let expanded = 0
  let vendor: StackFrame[] = []
  const flushVendor = () => {
    if (vendor.length === 0) return
    const items = vendor
      .map(
        (frame) =>
          `<li><code>${escapeHtml(frame.fn ?? '(anonymous)')}</code> <span class="muted">${escapeHtml(
            shortPath(frame.file, basePath),
          )}:${frame.line}</span></li>`,
      )
      .join('')
    parts.push(
      `<details class="vendor"><summary>${vendor.length} framework and Node frame${
        vendor.length === 1 ? '' : 's'
      }</summary><ul>${items}</ul></details>`,
    )
    vendor = []
  }
  for (const frame of frames) {
    if (!frame.app) {
      vendor.push(frame)
      continue
    }
    flushVendor()
    const where = `${escapeHtml(shortPath(frame.file, basePath))}:${frame.line}`
    const name = escapeHtml(frame.fn ?? '(anonymous)')
    const code = expanded < EXPANDED_FRAMES ? await snippet(frame, files) : undefined
    expanded++
    if (code === undefined) {
      parts.push(
        `<div class="frame"><p><code>${name}</code> <span class="muted">${where}</span></p></div>`,
      )
      continue
    }
    const lines = code.lines
      .map((text, index) => {
        const number = code.start + index
        const mark = number === frame.line ? ' class="hit"' : ''
        return `<span${mark}><i>${number}</i>${escapeHtml(text) || ' '}</span>`
      })
      .join('\n')
    parts.push(
      `<div class="frame"><p><code>${name}</code> <span class="muted">${where}</span></p><pre>${lines}</pre></div>`,
    )
  }
  flushVendor()
  return parts.join('\n')
}

function markdown(
  info: ErrorInfo,
  chain: readonly ErrorInfo[],
  request: { method: string; url: string; route: string | undefined },
  app: { environment: string; node: string; amphion: string },
  basePath: string,
): string {
  const lines = [`# ${info.name}${info.code ? ` (${info.code})` : ''}`, '', info.message, '']
  if (info.help) lines.push(`Fix: ${info.help}`, '')
  lines.push(
    `${request.method} ${request.url}${request.route ? ` (route ${request.route})` : ''}`,
    '',
  )
  lines.push('## Stack', '')
  for (const frame of info.frames.slice(0, 20)) {
    lines.push(`- ${frame.fn ?? '(anonymous)'} ${shortPath(frame.file, basePath)}:${frame.line}`)
  }
  for (const cause of chain) {
    lines.push('', `## Caused by ${cause.name}`, '', cause.message)
    const first = cause.frames[0]
    if (first)
      lines.push(
        '',
        `- ${first.fn ?? '(anonymous)'} ${shortPath(first.file, basePath)}:${first.line}`,
      )
  }
  lines.push('', `Environment: ${app.environment}, Node ${app.node}, Amphion ${app.amphion}`)
  return lines.join('\n')
}

const STYLE = `
:root{color-scheme:light dark;--fg:#1f2937;--bg:#f9fafb;--card:#fff;--muted:#6b7280;--line:#e5e7eb;--hit:#fee2e2;--accent:#b91c1c}
@media (prefers-color-scheme:dark){:root{--fg:#e5e7eb;--bg:#111827;--card:#1f2937;--muted:#9ca3af;--line:#374151;--hit:#7f1d1d;--accent:#f87171}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:72rem;margin:0 auto;padding:2rem 1.5rem}section{background:var(--card);border:1px solid var(--line);border-radius:.5rem;padding:1rem 1.25rem;margin:0 0 1rem}
h1{font-size:1.5rem;margin:.25rem 0;word-break:break-word}h2{font-size:1rem;margin:0 0 .5rem}.kind{color:var(--accent);font-weight:600}
.muted{color:var(--muted)}.help{border-left:3px solid var(--accent);padding-left:.75rem}
pre{margin:.5rem 0 0;padding:.5rem 0;overflow-x:auto;font:13px/1.45 ui-monospace,monospace;border:1px solid var(--line);border-radius:.375rem}
pre span{display:block;padding:0 .75rem;white-space:pre}pre span.hit{background:var(--hit)}pre i{display:inline-block;width:3.5em;color:var(--muted);font-style:normal;user-select:none}
.frame{margin:0 0 1rem}.frame p{margin:0}details.vendor{margin:0 0 1rem}details.vendor ul{margin:.25rem 0;padding-left:1.25rem;font-size:13px}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;vertical-align:top;padding:.25rem .5rem;border-top:1px solid var(--line)}th{width:14rem;font-weight:500;color:var(--muted)}
td code{word-break:break-all}button{font:inherit;padding:.25rem .75rem;border:1px solid var(--line);border-radius:.375rem;background:var(--bg);color:var(--fg);cursor:pointer}
header{display:flex;justify-content:space-between;gap:1rem;align-items:start}textarea{display:none}
`

const SCRIPT = `document.getElementById('copy').addEventListener('click',async(event)=>{const button=event.currentTarget;await navigator.clipboard.writeText(document.getElementById('markdown').value);button.textContent='Copied'})`

/**
 * Amphion's development error page: the error with its code and fix hint, the source around
 * each frame of the app's code, the causes, the request (with secret values redacted) and a
 * "Copy as Markdown" button. Every value is escaped, and the only script and style carry the
 * nonce, so the page works under `default-src 'none'`.
 */
export async function renderDebugPage(
  error: unknown,
  ctx: HttpContext,
  app: DebugPageApp,
  nonce: string,
): Promise<string> {
  const info = infoOf(error)
  const chain = causes(error)
  const files = new Map<string, string[] | undefined>()
  const request = ctx.request
  const route = ctx.route
  const status = (error as { status?: unknown } | null)?.status
  const statusText =
    typeof status === 'number'
      ? `${status} ${STATUS_CODES[status] ?? ''}`.trim()
      : '500 Internal Server Error'
  const versions = {
    environment: app.environment,
    node: process.versions.node,
    amphion: await version(),
  }
  const requestInfo = {
    method: request.method(),
    url: safeUrl(request.fullUrl()),
    route: route?.getName() ?? route?.uri,
  }

  const causesHtml = (
    await Promise.all(
      chain.map(
        async (cause) =>
          `<section><h2>Caused by <span class="kind">${escapeHtml(cause.name)}</span></h2><p>${escapeHtml(
            cause.message,
          )}</p>${await framesHtml(cause.frames, app.basePath, files)}</section>`,
      ),
    )
  ).join('\n')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(`${info.name}: ${info.message}`.slice(0, 200))}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
<section>
<header>
<div>
<p class="muted">${escapeHtml(statusText)}${info.code ? ` · <code>${escapeHtml(info.code)}</code>` : ''}</p>
<p class="kind">${escapeHtml(info.name)}</p>
<h1>${escapeHtml(info.message)}</h1>
</div>
<button id="copy" type="button">Copy as Markdown</button>
</header>
${info.help ? `<p class="help">${escapeHtml(info.help)}</p>` : ''}
</section>
<section>
<h2>Stack</h2>
${await framesHtml(info.frames, app.basePath, files)}
</section>
${causesHtml}
<section>
<h2>Request</h2>
${table({
  method: requestInfo.method,
  url: requestInfo.url,
  route: route
    ? `${route.methods.join('|')} ${route.uri}${route.getName() ? ` (${route.getName()})` : ''}`
    : 'none matched',
})}
<h2>Route parameters</h2>
${table(redactDeep(stringRecord(ctx.params as Record<string, unknown>)) as Record<string, unknown>)}
<h2>Query</h2>
${table(redactDeep(request.query()) as Record<string, unknown>)}
<h2>Headers</h2>
${table(redact(flatHeaders(request.headers() as Record<string, string | string[] | undefined>)))}
</section>
<section>
<h2>App</h2>
${table({ environment: versions.environment, node: versions.node, amphion: versions.amphion })}
</section>
<textarea id="markdown" readonly>${escapeHtml(markdown(info, chain, requestInfo, versions, app.basePath))}</textarea>
</main>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>
`
}

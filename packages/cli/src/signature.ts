import { InvalidCommandSignatureException } from './errors.ts'

/** A positional argument declared in a signature: `{name}`, `{name?}`, `{name=default}`, `{names*}`. */
export interface ArgumentDefinition {
  readonly name: string
  readonly description: string
  readonly required: boolean
  /** `{names*}`: takes every remaining positional value. */
  readonly array: boolean
  readonly default: string | readonly string[] | null
}

/** An option declared in a signature: `{--force}`, `{--Q|queue=}`, `{--id=*}`, `{--env=local}`. */
export interface OptionDefinition {
  readonly name: string
  /** A one-letter alias: `Q` in `{--Q|queue}`. */
  readonly shortcut: string | undefined
  readonly description: string
  /** False for a flag (`{--force}`), true for an option that takes a value (`{--queue=}`). */
  readonly acceptsValue: boolean
  /** `{--id=*}`: may be given several times, collected into a list. */
  readonly array: boolean
  readonly default: string | boolean | readonly string[] | null
}

/** What a signature string declares. */
export interface CommandDefinition {
  readonly name: string
  readonly arguments: readonly ArgumentDefinition[]
  readonly options: readonly OptionDefinition[]
}

const NAME = /^[a-z][\w:-]*$/i
const PARAM = /^[a-z_][\w-]*$/i

/**
 * Parses an Artisan-style signature:
 *
 * ```ts
 * parseSignature('mail:send {user : The user id} {--Q|queue= : The queue to use} {--force}')
 * ```
 *
 * - Arguments: `{name}` (required), `{name?}` (optional), `{name=default}`, `{names*}` (one or
 *   more values), `{names?*}` (zero or more).
 * - Options: `{--force}` (a flag), `{--queue=}` (takes a value), `{--queue=default}`,
 *   `{--id=*}` (repeatable), `{--Q|queue}` (with a one-letter shortcut).
 * - Anything after ` : ` is the description shown by `help`.
 */
export function parseSignature(signature: string): CommandDefinition {
  const trimmed = signature.trim()
  const name = trimmed.split(/[\s{]/, 1)[0] ?? ''
  if (!NAME.test(name)) {
    throw new InvalidCommandSignatureException(
      `The signature "${trimmed}" does not start with a command name.`,
    )
  }

  const rest = trimmed.slice(name.length)
  const tokens: string[] = []
  const outside = rest.replace(/\{([^}]*)\}/g, (_match, token: string) => {
    tokens.push(token.trim())
    return ''
  })
  if (outside.trim() !== '') {
    throw new InvalidCommandSignatureException(
      `The signature of "${name}" has text outside braces: "${outside.trim()}".`,
    )
  }

  const args: ArgumentDefinition[] = []
  const options: OptionDefinition[] = []
  for (const token of tokens) {
    const [spec = '', ...description] = token.split(/\s+:\s+|\s+:$/)
    const text = description.join(' : ').trim()
    if (spec.startsWith('-')) options.push(parseOption(name, spec.trim(), text))
    else args.push(parseArgument(name, spec.trim(), text))
  }

  checkArguments(name, args)
  checkOptions(name, options)
  return { name, arguments: args, options }
}

function parseArgument(command: string, spec: string, description: string): ArgumentDefinition {
  let body = spec
  let defaultValue: string | null = null
  const equals = body.indexOf('=')
  if (equals !== -1) {
    defaultValue = body.slice(equals + 1).trim()
    body = body.slice(0, equals).trim()
  }
  const array = body.endsWith('*')
  if (array) body = body.slice(0, -1)
  const optional = body.endsWith('?')
  if (optional) body = body.slice(0, -1)
  if (!PARAM.test(body)) {
    throw new InvalidCommandSignatureException(
      `The signature of "${command}" has an invalid argument "{${spec}}".`,
    )
  }
  return {
    name: body,
    description,
    required: !optional && equals === -1,
    array,
    default: array ? (defaultValue === null ? [] : [defaultValue]) : defaultValue,
  }
}

function parseOption(command: string, spec: string, description: string): OptionDefinition {
  let body = spec.replace(/^--?/, '')
  let shortcut: string | undefined
  const pipe = body.indexOf('|')
  if (pipe !== -1) {
    shortcut = body.slice(0, pipe).replace(/^-/, '')
    body = body.slice(pipe + 1).replace(/^--?/, '')
    if (!/^[a-z]$/i.test(shortcut)) {
      throw new InvalidCommandSignatureException(
        `The option shortcut "-${shortcut}" in "${command}" must be a single letter.`,
      )
    }
  }

  let acceptsValue = false
  let array = false
  let defaultValue: string | boolean | readonly string[] | null = false
  const equals = body.indexOf('=')
  if (equals !== -1) {
    acceptsValue = true
    const value = body.slice(equals + 1).trim()
    body = body.slice(0, equals).trim()
    if (value === '*') {
      array = true
      defaultValue = []
    } else {
      defaultValue = value === '' ? null : value
    }
  }
  if (!PARAM.test(body)) {
    throw new InvalidCommandSignatureException(
      `The signature of "${command}" has an invalid option "{${spec}}".`,
    )
  }
  return { name: body, shortcut, description, acceptsValue, array, default: defaultValue }
}

function checkArguments(command: string, args: readonly ArgumentDefinition[]): void {
  const seen = new Set<string>()
  let optionalSeen = false
  for (const [index, arg] of args.entries()) {
    if (seen.has(arg.name)) {
      throw new InvalidCommandSignatureException(
        `The signature of "${command}" declares the argument "${arg.name}" twice.`,
      )
    }
    seen.add(arg.name)
    if (arg.array && index !== args.length - 1) {
      throw new InvalidCommandSignatureException(
        `The array argument "${arg.name}" of "${command}" must be the last argument.`,
      )
    }
    if (arg.required && optionalSeen) {
      throw new InvalidCommandSignatureException(
        `The required argument "${arg.name}" of "${command}" cannot follow an optional one.`,
      )
    }
    if (!arg.required) optionalSeen = true
  }
}

function checkOptions(command: string, options: readonly OptionDefinition[]): void {
  const names = new Set<string>()
  const shortcuts = new Set<string>()
  for (const option of options) {
    if (names.has(option.name)) {
      throw new InvalidCommandSignatureException(
        `The signature of "${command}" declares the option "--${option.name}" twice.`,
      )
    }
    names.add(option.name)
    if (option.shortcut !== undefined) {
      if (shortcuts.has(option.shortcut)) {
        throw new InvalidCommandSignatureException(
          `The signature of "${command}" uses the shortcut "-${option.shortcut}" twice.`,
        )
      }
      shortcuts.add(option.shortcut)
    }
  }
}

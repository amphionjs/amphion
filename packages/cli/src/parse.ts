import { type ParseArgsOptionsConfig, parseArgs } from 'node:util'
import { InvalidCommandInputException } from './errors.ts'
import type { CommandDefinition, OptionDefinition } from './signature.ts'
import { suggest } from './support.ts'

/** The value of an argument: a string, a list for `{names*}`, or null when left out. */
export type ArgumentValue = string | string[] | null

/** The value of an option: a boolean for a flag, a string, a list for `{--id=*}`, or null. */
export type OptionValue = string | boolean | string[] | null

/** Arguments and options read from the command line. */
export interface CommandInput {
  readonly arguments: Record<string, ArgumentValue>
  readonly options: Record<string, OptionValue>
}

/** Options every command accepts, like Symfony Console's. */
export const GLOBAL_OPTIONS: readonly OptionDefinition[] = [
  global('help', 'h', 'Display help for the command'),
  global('quiet', 'q', 'Do not output any message'),
  global('verbose', 'v', 'Show more detail'),
  global('no-interaction', 'n', 'Do not ask any interactive question'),
  global('json', undefined, 'Print the result as JSON, for scripts and AI agents'),
]

function global(name: string, shortcut: string | undefined, description: string): OptionDefinition {
  return { name, shortcut, description, acceptsValue: false, array: false, default: false }
}

/** The command's own options plus the global ones it does not override. */
export function allOptions(definition: CommandDefinition): OptionDefinition[] {
  const names = new Set(definition.options.map((option) => option.name))
  const shortcuts = new Set(definition.options.map((option) => option.shortcut))
  return [
    ...definition.options,
    ...GLOBAL_OPTIONS.filter((option) => !names.has(option.name)).map((option) =>
      shortcuts.has(option.shortcut) ? { ...option, shortcut: undefined } : option,
    ),
  ]
}

/**
 * Reads `argv` (the words after the command name) against a command's definition, through
 * Node's `util.parseArgs`. Unknown options, values given to flags, missing values and extra
 * arguments are reported as `E_INVALID_COMMAND_INPUT`; missing required arguments too, unless
 * `partial` is set (used for `--help`).
 */
export function parseInput(
  definition: CommandDefinition,
  argv: readonly string[],
  { partial = false }: { partial?: boolean } = {},
): CommandInput {
  const options = allOptions(definition)
  const config: ParseArgsOptionsConfig = {}
  for (const option of options) {
    config[option.name] = {
      type: option.acceptsValue ? 'string' : 'boolean',
      multiple: option.array,
      ...(option.shortcut === undefined ? {} : { short: option.shortcut }),
    }
  }

  // Non-strict, so we can report problems in our own words (with suggestions) from the tokens.
  const { positionals, tokens } = parseArgs({
    args: [...argv],
    options: config,
    strict: false,
    allowPositionals: true,
    tokens: true,
  })

  const byName = new Map(options.map((option) => [option.name, option]))
  const values: Record<string, OptionValue> = {}
  for (const option of options) {
    values[option.name] = Array.isArray(option.default)
      ? [...option.default]
      : (option.default as OptionValue)
  }

  const help = `Run node lyre.ts help ${definition.name} to see its arguments and options.`
  for (const token of tokens) {
    if (token.kind !== 'option') continue
    const option = byName.get(token.name)
    const typed = token.rawName.startsWith('--') ? token.rawName : `--${token.name}`
    if (option === undefined) {
      const close = suggest(token.name, byName.keys(), 1)
      throw new InvalidCommandInputException(`The "${token.rawName}" option does not exist.`, {
        help: close[0] === undefined ? help : `Did you mean --${close[0]}?`,
      })
    }
    if (!option.acceptsValue) {
      if (token.value !== undefined) {
        throw new InvalidCommandInputException(`The "${typed}" option does not accept a value.`, {
          help,
        })
      }
      values[option.name] = true
      continue
    }
    const value = token.value
    if (value === undefined || (!token.inlineValue && value.startsWith('-'))) {
      throw new InvalidCommandInputException(`The "${typed}" option requires a value.`, { help })
    }
    if (option.array) {
      const list = values[option.name]
      values[option.name] = Array.isArray(list) ? [...list, value] : [value]
    } else {
      values[option.name] = value
    }
  }

  const args: Record<string, ArgumentValue> = {}
  const remaining = [...positionals]
  for (const arg of definition.arguments) {
    if (arg.array) {
      const list = remaining.splice(0)
      args[arg.name] = list.length > 0 ? list : [...(arg.default as readonly string[])]
    } else {
      const value = remaining.shift()
      args[arg.name] = value ?? (arg.default as string | null)
    }
  }

  if (remaining.length > 0) {
    const expected = definition.arguments.map((arg) => `"${arg.name}"`).join(', ')
    throw new InvalidCommandInputException(
      expected === ''
        ? `No arguments expected for "${definition.name}", got "${remaining[0]}".`
        : `Too many arguments, expected arguments ${expected}.`,
      { help },
    )
  }

  if (!partial) {
    const missing = definition.arguments.filter((arg) => {
      const value = args[arg.name]
      return arg.required && (value === null || (Array.isArray(value) && value.length === 0))
    })
    if (missing.length > 0) {
      throw new InvalidCommandInputException(
        `Not enough arguments (missing: ${missing.map((arg) => `"${arg.name}"`).join(', ')}).`,
        { help },
      )
    }
  }

  return { arguments: args, options: values }
}

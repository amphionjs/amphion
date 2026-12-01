import type { CommandClass } from './command.ts'
import { allOptions } from './parse.ts'
import type { ArgumentDefinition, CommandDefinition, OptionDefinition } from './signature.ts'

/** How a command appears in `list --json` and `help --json`. */
export interface CommandDescription {
  name: string
  description: string
  usage: string
  help: string | null
  hidden: boolean
  arguments: {
    name: string
    description: string
    required: boolean
    array: boolean
    default: string | readonly string[] | null
  }[]
  options: {
    name: string
    shortcut: string | null
    description: string
    acceptsValue: boolean
    array: boolean
    default: string | boolean | readonly string[] | null
  }[]
}

/** A command's definition as plain JSON, for scripts and AI agents. */
export function describeCommand(
  command: CommandClass,
  definition: CommandDefinition,
): CommandDescription {
  return {
    name: definition.name,
    description: command.description ?? '',
    usage: usage(definition),
    help: command.help ?? null,
    hidden: command.hidden ?? false,
    arguments: definition.arguments.map((arg) => ({
      name: arg.name,
      description: arg.description,
      required: arg.required,
      array: arg.array,
      default: arg.default,
    })),
    options: allOptions(definition).map((option) => ({
      name: option.name,
      shortcut: option.shortcut ?? null,
      description: option.description,
      acceptsValue: option.acceptsValue,
      array: option.array,
      default: option.default,
    })),
  }
}

/** `make:controller [options] [--] <name>` */
export function usage(definition: CommandDefinition): string {
  const parts = [definition.name, '[options]']
  if (definition.arguments.length > 0) parts.push('[--]')
  for (const arg of definition.arguments) parts.push(argumentUsage(arg))
  return parts.join(' ')
}

function argumentUsage(arg: ArgumentDefinition): string {
  const base = `<${arg.name}>${arg.array ? '...' : ''}`
  return arg.required ? base : `[${base}]`
}

/** `-r, --resource`, `    --queue=QUEUE` */
export function optionLabel(option: OptionDefinition): string {
  const short = option.shortcut === undefined ? '    ' : `-${option.shortcut}, `
  const value = option.acceptsValue ? `=${option.name.toUpperCase().replace(/-/g, '_')}` : ''
  return `${short}--${option.name}${value}`
}

/** ` [default: "x"]`, ` (multiple values allowed)`, or nothing. */
export function optionNote(option: OptionDefinition): string {
  let note = ''
  if (option.acceptsValue && option.default !== null && !Array.isArray(option.default)) {
    note += ` [default: ${JSON.stringify(option.default)}]`
  }
  if (option.array) note += ' (multiple values allowed)'
  return note
}

/** ` [default: "x"]` for an argument with a default. */
export function argumentNote(arg: ArgumentDefinition): string {
  if (arg.default === null || (Array.isArray(arg.default) && arg.default.length === 0)) return ''
  return ` [default: ${JSON.stringify(arg.default)}]`
}

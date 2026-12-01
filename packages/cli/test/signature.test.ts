import { describe, expect, it } from 'vitest'
import {
  InvalidCommandInputException,
  InvalidCommandSignatureException,
  parseInput,
  parseSignature,
} from '../src/index.ts'

describe('parseSignature', () => {
  it('reads the name, arguments and options', () => {
    const definition = parseSignature(
      'mail:send {user : The id of the user} {--Q|queue= : The queue} {--force}',
    )
    expect(definition.name).toBe('mail:send')
    expect(definition.arguments).toEqual([
      {
        name: 'user',
        description: 'The id of the user',
        required: true,
        array: false,
        default: null,
      },
    ])
    expect(definition.options).toEqual([
      {
        name: 'queue',
        shortcut: 'Q',
        description: 'The queue',
        acceptsValue: true,
        array: false,
        default: null,
      },
      {
        name: 'force',
        shortcut: undefined,
        description: '',
        acceptsValue: false,
        array: false,
        default: false,
      },
    ])
  })

  it('supports every argument form', () => {
    const { arguments: args } = parseSignature('a {one} {two?} {three=x} {rest?*}')
    expect(
      args.map(({ name, required, array, default: value }) => [name, required, array, value]),
    ).toEqual([
      ['one', true, false, null],
      ['two', false, false, null],
      ['three', false, false, 'x'],
      ['rest', false, true, []],
    ])
    expect(parseSignature('a {names*}').arguments[0]).toMatchObject({ required: true, array: true })
  })

  it('supports option values, defaults and lists', () => {
    const { options } = parseSignature('a {--env=local} {--id=*} {--queue=}')
    expect(
      options.map(({ name, acceptsValue, array, default: value }) => [
        name,
        acceptsValue,
        array,
        value,
      ]),
    ).toEqual([
      ['env', true, false, 'local'],
      ['id', true, true, []],
      ['queue', true, false, null],
    ])
  })

  it('accepts signatures over several lines', () => {
    const definition = parseSignature(`make:thing
      {name : The name}
      {--force : Overwrite}`)
    expect(definition.arguments[0]?.name).toBe('name')
    expect(definition.options[0]?.name).toBe('force')
  })

  it('keeps colons inside descriptions', () => {
    const { arguments: args } = parseSignature('a {time : Format: HH:MM}')
    expect(args[0]?.description).toBe('Format: HH:MM')
  })

  it.each([
    ['', 'does not start with a command name'],
    ['{name}', 'does not start with a command name'],
    ['a stray {name}', 'text outside braces'],
    ['a {names*} {other}', 'must be the last argument'],
    ['a {one?} {two}', 'cannot follow an optional one'],
    ['a {name} {name}', 'twice'],
    ['a {--force} {--force}', 'twice'],
    ['a {--ab|force}', 'single letter'],
    ['a {--f|force} {--f|fast}', 'shortcut "-f" twice'],
    ['a {bad name}', 'invalid argument'],
  ])('rejects %j', (signature, message) => {
    expect(() => parseSignature(signature)).toThrow(InvalidCommandSignatureException)
    expect(() => parseSignature(signature)).toThrow(message)
  })
})

describe('parseInput', () => {
  const definition = parseSignature(
    'mail:send {user} {cc?*} {--Q|queue=} {--force} {--id=*} {--env=local}',
  )

  it('reads arguments and options, with defaults', () => {
    const input = parseInput(definition, ['7', 'a@x.io', 'b@x.io', '-Q', 'high', '--force'])
    expect(input.arguments).toEqual({ user: '7', cc: ['a@x.io', 'b@x.io'] })
    expect(input.options).toMatchObject({
      queue: 'high',
      force: true,
      id: [],
      env: 'local',
      help: false,
      quiet: false,
      json: false,
    })
  })

  it('collects repeated options and inline values', () => {
    const input = parseInput(definition, ['7', '--id=1', '--id', '2', '--env=prod'])
    expect(input.options.id).toEqual(['1', '2'])
    expect(input.options.env).toBe('prod')
  })

  it('accepts an empty inline value and values after --', () => {
    expect(parseInput(definition, ['7', '--queue=']).options.queue).toBe('')
    expect(parseInput(definition, ['7', '--', '--force']).arguments.cc).toEqual(['--force'])
  })

  it('reports problems in the shape Laravel uses', () => {
    const fail = (argv: string[]) => () => parseInput(definition, argv)
    expect(fail([])).toThrow('Not enough arguments (missing: "user").')
    expect(fail(['7', '--forse'])).toThrow('The "--forse" option does not exist.')
    expect(fail(['7', '--force=yes'])).toThrow('The "--force" option does not accept a value.')
    expect(fail(['7', '--queue'])).toThrow('The "--queue" option requires a value.')
    expect(fail(['7', '--queue', '--force'])).toThrow('The "--queue" option requires a value.')
    expect(fail(['7', '-x'])).toThrow(InvalidCommandInputException)
  })

  it('suggests the closest option', () => {
    try {
      parseInput(definition, ['7', '--forse'])
      expect.unreachable()
    } catch (error) {
      expect((error as InvalidCommandInputException).help).toBe('Did you mean --force?')
    }
  })

  it('rejects extra arguments', () => {
    const none = parseSignature('about')
    expect(() => parseInput(none, ['extra'])).toThrow('No arguments expected for "about"')
    const one = parseSignature('a {name}')
    expect(() => parseInput(one, ['x', 'y'])).toThrow(
      'Too many arguments, expected arguments "name".',
    )
  })

  it('skips the missing-argument check for --help', () => {
    expect(parseInput(definition, ['--help'], { partial: true }).options.help).toBe(true)
  })

  it('lets a command reuse a global shortcut', () => {
    const own = parseSignature('a {--v|vendor}')
    const input = parseInput(own, ['-v'])
    expect(input.options).toMatchObject({ vendor: true, verbose: false })
  })
})

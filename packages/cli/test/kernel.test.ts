import { Application, Container, ServiceProvider } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import { Command, type CommandEntry, ConsoleKernel, FakePrompter, Lyre } from '../src/index.ts'

const basePath = new URL('./fixtures/app/', import.meta.url)
const apps: Application[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) await app.terminate()
  Container.setInstance(undefined)
})

function makeApp(commands: CommandEntry[] = []): Application {
  class TestProvider extends ServiceProvider {
    commands = commands
  }
  const app = Application.configure({ basePath }).withProviders([TestProvider]).create()
  apps.push(app)
  return app
}

class AskCommand extends Command {
  static signature = 'ask {--secret}'
  static description = 'Asks things'

  async handle() {
    const name = await this.ask('What is your name?', { default: 'Guest' })
    const sure = await this.confirm('Sure?')
    const color = await this.choice('Color?', ['red', 'blue'], 'red')
    if (this.option('secret')) await this.secret('Password?')
    this.line(`${name} ${sure} ${color}`)
  }
}

class FailCommand extends Command {
  static signature = 'fail-now'
  handle() {
    this.fail('It broke.')
  }
}

class CallerCommand extends Command {
  static signature = 'caller'
  async handle() {
    const code = await this.call('app:greet', ['Ann'])
    const silent = await this.callSilently('app:greet', ['Bob'])
    this.line(`codes ${code} ${silent}`)
  }
}

class ThrowCommand extends Command {
  static signature = 'throw'
  handle() {
    throw new TypeError('Plain error.')
  }
}

describe('discovery', () => {
  it('lists built-in, provider, app and closure commands, grouped by namespace', async () => {
    const app = makeApp([AskCommand, async () => ({ default: FailCommand })])
    const { exitCode, output } = await Lyre.call(app, 'list')
    expect(exitCode).toBe(0)
    for (const name of [
      'about',
      'make:controller',
      'key:generate',
      'ask',
      'fail-now',
      'app:greet',
      'inspire',
    ]) {
      expect(output).toContain(name)
    }
    expect(output).toContain('Display an inspiring quote')
    expect(output).not.toContain('app:secret')
    expect(output).not.toContain('helper')
    // Commands without a namespace come first, then the groups.
    expect(output.indexOf('inspire')).toBeLessThan(output.indexOf(' app\n'))
  })

  it('lists one namespace, and lyre <namespace> does the same', async () => {
    const app = makeApp()
    const { output } = await Lyre.call(app, 'list make')
    expect(output).toContain('make:controller')
    expect(output).not.toContain('key:generate')
    expect((await Lyre.call(app, 'make')).output).toContain('make:provider')
  })

  it('prints every command definition with --json', async () => {
    const app = makeApp()
    const { output } = await Lyre.call(app, 'list --json')
    const parsed = JSON.parse(output) as {
      commands: { name: string; options: { name: string }[] }[]
    }
    const greet = parsed.commands.find((command) => command.name === 'app:greet')
    expect(greet?.options.map((option) => option.name)).toContain('shout')
  })

  it('boots the app in console mode', async () => {
    const app = makeApp()
    await Lyre.call(app, 'list')
    expect(app.runningInConsole()).toBe(true)
    expect(app.isBooted()).toBe(true)
  })

  it('keeps closure commands for a second app with the same routes file', async () => {
    const first = makeApp()
    await ConsoleKernel.for(first).commands()
    const second = makeApp()
    expect((await ConsoleKernel.for(second).commands()).has('inspire')).toBe(true)
  })
})

describe('running commands', () => {
  it('runs an app command with arguments, options and method injection', async () => {
    const app = makeApp()
    const result = await Lyre.call(app, 'app:greet Ann --shout')
    expect(result).toMatchObject({ exitCode: 0, errorOutput: '' })
    expect(result.output).toBe('HELLO, ANN, FROM FIXTURE APP!\n')
  })

  it('runs closure commands with the command as `this`', async () => {
    const { output } = await Lyre.call(makeApp(), 'inspire --author')
    expect(output).toBe('Simplicity is the ultimate sophistication.\nLeonardo da Vinci\n')
  })

  it('returns the exit code from handle()', async () => {
    expect((await Lyre.call(makeApp(), 'app:secret')).exitCode).toBe(3)
  })

  it('reports an unknown command with suggestions', async () => {
    const { exitCode, errorOutput } = await Lyre.call(makeApp(), 'app:gret')
    expect(exitCode).toBe(1)
    expect(errorOutput).toContain('E_COMMAND_NOT_FOUND: Command "app:gret" is not defined.')
    expect(errorOutput).toContain('Did you mean app:greet?')
  })

  it('reports bad input', async () => {
    const { exitCode, errorOutput } = await Lyre.call(makeApp(), 'app:greet')
    expect(exitCode).toBe(1)
    expect(errorOutput).toContain(
      'E_INVALID_COMMAND_INPUT: Not enough arguments (missing: "name").',
    )
  })

  it('fails with this.fail() and prints plain errors with their stack', async () => {
    const app = makeApp([FailCommand, ThrowCommand])
    const failed = await Lyre.call(app, 'fail-now')
    expect(failed.exitCode).toBe(1)
    expect(failed.errorOutput).toContain('E_COMMAND_FAILED: It broke.')
    const thrown = await Lyre.call(app, 'throw')
    expect(thrown.exitCode).toBe(1)
    expect(thrown.errorOutput).toContain('TypeError: Plain error.')
    expect(thrown.errorOutput).toContain('kernel.test.ts')
  })

  it('prints errors as JSON on stdout with --json', async () => {
    const { output } = await Lyre.call(makeApp(), 'app:greet --json')
    expect(JSON.parse(output)).toEqual({
      error: {
        code: 'E_INVALID_COMMAND_INPUT',
        message: 'Not enough arguments (missing: "name").',
        help: 'Run node lyre.ts help app:greet to see its arguments and options.',
      },
    })
  })

  it('shows help with -h, and as JSON', async () => {
    const app = makeApp()
    const { output } = await Lyre.call(app, 'app:greet -h')
    expect(output).toContain('Greet someone')
    expect(output).toContain('node lyre.ts app:greet [options] [--] <name>')
    expect(output).toContain('--shout')
    const json = JSON.parse((await Lyre.call(app, 'help app:greet --json')).output)
    expect(json).toMatchObject({ name: 'app:greet', usage: 'app:greet [options] [--] <name>' })
  })

  it('prints the version', async () => {
    const { output } = await Lyre.call(makeApp(), '--version')
    expect(output).toMatch(/^Amphion Framework \d+\.\d+\.\d+/)
  })

  it('stays quiet with -q', async () => {
    const { output } = await Lyre.call(makeApp(), 'app:greet Ann -q')
    expect(output).toBe('')
  })

  it('runs other commands with call() and callSilently()', async () => {
    const { output } = await Lyre.call(makeApp([CallerCommand]), 'caller')
    expect(output).toBe('Hello, Ann, from Fixture App!\ncodes 0 0\n')
  })

  it('terminates the app and sets process.exitCode in Lyre.handle()', async () => {
    const app = makeApp()
    const before = process.exitCode
    const writes: string[] = []
    const write = process.stdout.write
    process.stdout.write = ((chunk: string) => {
      writes.push(chunk)
      return true
    }) as typeof process.stdout.write
    try {
      expect(await Lyre.handle(app, ['app:secret'])).toBe(3)
      expect(process.exitCode).toBe(3)
    } finally {
      process.stdout.write = write
      process.exitCode = before
    }
    expect(app.state).toBe('terminated')
  })
})

describe('prompts', () => {
  it('answers from a FakePrompter', async () => {
    const prompter = new FakePrompter({
      'What is your name?': 'Ann',
      'Sure?': true,
      'Color?': 'blue',
    })
    const { output } = await Lyre.call(makeApp([AskCommand]), 'ask', { prompter })
    expect(output).toBe('Ann true blue\n')
    expect(prompter.asked).toEqual(['What is your name?', 'Sure?', 'Color?'])
  })

  it('uses the defaults when nobody can answer', async () => {
    const { output } = await Lyre.call(makeApp([AskCommand]), 'ask')
    expect(output).toBe('Guest false red\n')
  })

  it('fails a prompt without a default when nobody can answer', async () => {
    const { exitCode, errorOutput } = await Lyre.call(makeApp([AskCommand]), 'ask --secret')
    expect(exitCode).toBe(1)
    expect(errorOutput).toContain(
      'E_PROMPT_NON_INTERACTIVE: Cannot ask "Password?" without a terminal.',
    )
  })

  it('fails the test on an unexpected question', async () => {
    const { errorOutput } = await Lyre.call(makeApp([AskCommand]), 'ask', {
      prompter: new FakePrompter({}),
    })
    expect(errorOutput).toContain('FakePrompter: no answer for the question "What is your name?".')
  })
})

describe('Command', () => {
  it('refuses undeclared arguments and options', async () => {
    class Typo extends Command {
      static signature = 'typo {name}'
      handle() {
        this.option('nmae')
      }
    }
    const { errorOutput } = await Lyre.call(makeApp([Typo]), 'typo x')
    expect(errorOutput).toContain('E_UNKNOWN_ARGUMENT: The "typo" command has no option "--nmae".')
  })

  it('cannot be used outside the kernel', () => {
    class Lonely extends Command {
      static signature = 'lonely'
    }
    expect(() => new Lonely().app).toThrow('Lonely is not running')
  })
})

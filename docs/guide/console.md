# The lyre console

`lyre` is Amphion's command line, the counterpart of Laravel's Artisan. It lives in `lyre.ts` at the root of your app:

```ts
// lyre.ts
import { Lyre } from '@amphion/cli'
import app from '#bootstrap/app.ts'

await Lyre.handle(app, process.argv.slice(2))
```

Run it with Node:

```bash
node lyre.ts list                  # every command
node lyre.ts help make:controller  # one command's arguments and options
node lyre.ts make:controller --help
```

`node lyre.ts make` lists the commands in the `make` namespace. A mistyped command or option gets a suggestion:

```text
E_COMMAND_NOT_FOUND: Command "mak:controller" is not defined.
Did you mean make:controller?
```

## Built-in commands

| Command | What it does |
| --- | --- |
| `list`, `help` | List the commands; describe one |
| `about` | The app's name, environment, debug mode, versions and providers |
| `env:check` | Checks that every variable in `.env.example` is set and that `APP_KEY` is valid. It never prints a value |
| `key:generate` | Writes a new `APP_KEY` to `.env` ([encryption](./encryption#generating-a-key)) |
| `serve` | Runs `server.ts` and restarts it when a file changes, with Vite's dev server when the app has a `vite.config.ts` ([Vite](./vite#development); `--no-vite` skips it) |
| `tinker` | A REPL with the app booted ([tinker](./tinker)) |
| `route:list`, `route:types` | List the routes; write the [route types](./urls#typed-route-names) |
| `migrate`, `migrate:rollback`, `migrate:reset`, `migrate:refresh`, `migrate:fresh`, `migrate:status`, `migrate:install` | Run and undo [migrations](./migrations) (`@amphion/database`) |
| `db:seed`, `db:wipe` | Run the [seeders](./seeding); drop every table |
| `lang:publish` | Copies the framework's English messages to `lang/en/` ([localization](./localization#translation-files), `@amphion/translation`) |
| `inertia:start-ssr` | Runs a separate server-side rendering server ([frontend](./frontend#server-side-rendering), `@amphion/inertia`) |
| `make:*`, `stub:publish` | [Generators](./generators) |

## Options every command accepts

| Option | Effect |
| --- | --- |
| `-h`, `--help` | Show the command's help |
| `-q`, `--quiet` | Print nothing but errors |
| `-v`, `--verbose` | Show more detail, such as stack traces and route middleware |
| `-n`, `--no-interaction` | Never ask a question: prompts use their defaults |
| `--json` | Print the result as one JSON document on stdout |
| `-V`, `--version` | Print the Amphion version (`node lyre.ts -V`) |

`--json` is for scripts and AI agents. With it, stdout carries only the JSON document; messages go to stderr. Errors become `{ "error": { "code", "message", "help" } }`. So keep your own logs on stderr (`console.error`), or they will mix into the JSON.

```bash
node lyre.ts route:list --json
node lyre.ts about --json
node lyre.ts list --json   # every command with its arguments and options
```

## How commands run

Each command boots the app in console mode, so `app.runningInConsole()` returns `true`. Providers can use it to skip work that only a server needs. For example, the HTTP provider does not insist on `APP_KEY` in console mode, which is how `key:generate` can run before a key exists. When the command finishes, the app terminates and every provider's `shutdown()` runs.

The exit code is 0 on success and 1 on an error. Errors print as `E_CODE: message` followed by a hint.

## Writing commands

Generate a command with `node lyre.ts make:command SendEmails`. Commands live in `app/Console/Commands`, and every file there whose default export extends `Command` is found automatically:

```ts
// app/Console/Commands/SendEmails.ts
import { Command } from '@amphion/cli'
import Mailer from '#app/Services/Mailer.ts'

export default class SendEmails extends Command {
  static signature = `mail:send
    {user : The id of the user}
    {--queue= : The queue to use}
    {--force : Send even if the user unsubscribed}`
  static description = 'Send a marketing email to a user'
  static methods = { handle: [Mailer] } as const

  async handle(mailer: Mailer) {
    const user = this.argument('user')
    const queue = this.option<string | null>('queue') ?? 'default'
    if (!this.option('force') && !(await this.confirm(`Email user ${user}?`, true))) return 1
    await mailer.send(user, queue)
    this.info('Email sent.')
  }
}
```

- `handle()` is called through the container, so `static inject` (constructor), `static methods` (method injection) and `resolve()` all work, as in controllers.
- It may return an exit code. Returning nothing means 0. `this.fail('message')` stops with exit code 1.
- Other static fields, all optional: `help` (longer text for `help`), `hidden` (left out of `list`) and `startApp` (run the providers' `ready()` hooks first, for long-running commands).

### Signatures

The signature is the command name followed by its arguments and options in braces, as in Laravel. Text after ` : ` is the description that `help` shows.

| Signature | Meaning | `this.argument()` / `this.option()` |
| --- | --- | --- |
| `{user}` | Required argument | `string` |
| `{user?}` | Optional argument | `string \| null` |
| `{user=ann}` | Optional, with a default | `string` |
| `{users*}` | One or more values | `string[]` |
| `{users?*}` | Zero or more values | `string[]` |
| `{--force}` | Flag | `boolean` |
| `{--queue=}` | Option with a value | `string \| null` |
| `{--queue=default}` | With a default | `string` |
| `{--id=*}` | Repeatable: `--id=1 --id=2` | `string[]` |
| `{--Q\|queue=}` | With a one-letter shortcut: `-Q high` | |

Arguments and options are parsed with Node's built-in `util.parseArgs`. A missing argument, an unknown option or a value given to a flag stops the command with `E_INVALID_COMMAND_INPUT` before `handle()` runs.

`this.argument()` returns `string` by default. Pass the type the signature guarantees for other forms: `this.argument<string | null>('user')`, `this.argument<string[]>('users')`. Asking for a name the signature does not declare throws `E_UNKNOWN_ARGUMENT`. `this.arguments()` and `this.options()` return them all.

### Output

| Method | Prints |
| --- | --- |
| `this.line(text, style?)` | A line, optionally styled: `'bold'`, `['red', 'underline']` |
| `this.info(text)` | A green line |
| `this.comment(text)` | A yellow line |
| `this.warn(text)`, `this.error(text)` | A warning or an error, on stderr |
| `this.newLine(count?)` | Empty lines |
| `this.table(headers, rows)` | A bordered table |
| `this.json(value)` | JSON on stdout. Check `this.wantsJson()` to support `--json` |
| `this.progress(total)` | A progress bar: `bar.advance()`, then `bar.finish()` |

Colours come from Node's `util.styleText`. They are left out when output is not a terminal, and they honour `NO_COLOR` and `FORCE_COLOR`.

### Prompts

```ts
const name = await this.ask('What is your name?', { default: 'Ann' })
const password = await this.secret('Password?')
const sure = await this.confirm('Continue?', false)
const color = await this.choice('Color?', ['red', 'blue'], 'red')
```

Prompts are drawn by [@clack/prompts](https://github.com/bombshell-dev/clack). When nobody can answer (no terminal, or `--no-interaction`), each prompt returns its default. `ask`, `secret` and `choice` without a default fail with `E_PROMPT_NON_INTERACTIVE`.

### Calling other commands

```ts
await this.call('route:types')
await this.callSilently('route:types', ['--path=types/routes.ts'])
```

Both return the exit code.

## Closure commands

For small commands, define a closure in `routes/console.ts`, which lyre loads automatically. Inside the closure, `this` is the command, as in Laravel. It is also passed as the first argument, so arrow functions work too:

```ts
// routes/console.ts
import { Lyre } from '@amphion/cli'

Lyre.command('inspire', function () {
  this.comment('Simplicity is the ultimate sophistication.')
}).purpose('Display an inspiring quote')

Lyre.command('greet {name}', (command) => {
  command.info(`Hello, ${command.argument('name')}!`)
})
```

## Commands from packages

A service provider adds commands through a `commands` field: classes, or loaders that import them only when lyre runs. The HTTP package adds `route:list` this way:

```ts
import type { CommandEntry } from '@amphion/cli'
import { ServiceProvider } from '@amphion/core'

export default class BillingServiceProvider extends ServiceProvider {
  commands: CommandEntry[] = [() => import('#app/Billing/Commands/ChargeCommand.ts')]
}
```

If two commands share a name, the later one wins. The order is: built-in commands, then providers, then `app/Console/Commands`, then `routes/console.ts`.

## Running commands in tests

`Lyre.call()` runs a command on a booted app and captures its output, like Laravel's `Artisan::call()`. The app stays booted, so a test can call several commands:

```ts
import { FakePrompter, Lyre } from '@amphion/cli'
import { expect, it } from 'vitest'
import app from '#bootstrap/app.ts'

it('lists the posts routes', async () => {
  const { exitCode, output } = await Lyre.call(app, 'route:list --json --name=posts')
  expect(exitCode).toBe(0)
  expect(JSON.parse(output)).toHaveLength(5)
})

it('answers prompts', async () => {
  const prompter = new FakePrompter({ 'Continue?': true })
  await Lyre.call(app, 'app:import', { prompter })
  expect(prompter.asked).toEqual(['Continue?'])
})
```

Without a `prompter`, prompts return their defaults. A `FakePrompter` fails on any question it has no answer for. `input` feeds text to stdin, which is how you test `tinker`.

## Errors

| Code | Meaning |
| --- | --- |
| `E_COMMAND_NOT_FOUND` | No command has that name. The hint suggests close ones |
| `E_INVALID_COMMAND_INPUT` | A missing argument, an unknown option, a missing value, or extra arguments |
| `E_INVALID_COMMAND_SIGNATURE` | A command's signature cannot be parsed |
| `E_UNKNOWN_ARGUMENT` | `argument()` or `option()` asked for a name the signature does not declare |
| `E_PROMPT_NON_INTERACTIVE` | A prompt without a default ran where nobody can answer |
| `E_PROMPT_CANCELLED` | The user pressed Ctrl+C or Escape at a prompt |
| `E_COMMAND_FAILED` | The command called `this.fail()` |
| `E_FILE_EXISTS`, `E_INVALID_NAME` | Generator errors ([generators](./generators)) |

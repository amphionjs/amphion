# @amphion/cli

The lyre command kernel, the Artisan of Amphion: Laravel-style command signatures, output helpers, prompts, the `make:*` generators, `key:generate`, `serve` and the `tinker` REPL.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: pre-alpha (v0.2).** Released since v0.1. v0.2: `confirmToProceed()` for destructive commands, and generators from other packages (`make:model`, `make:migration`...) with their own stubs.

```ts
// lyre.ts
import { Lyre } from '@amphion/cli'
import app from '#bootstrap/app.ts'

await Lyre.handle(app, process.argv.slice(2))
```

```ts
// app/Console/Commands/SendEmails.ts
import { Command } from '@amphion/cli'

export default class SendEmails extends Command {
  static signature = 'mail:send {user : The id of the user} {--queue= : The queue to use}'
  static description = 'Send a marketing email to a user'

  async handle() {
    this.info(`Sending to user ${this.argument('user')}...`)
  }
}
```

```bash
node lyre.ts list
node lyre.ts make:controller Posts --resource
node lyre.ts route:list --json
node lyre.ts tinker
node lyre.ts make:model Post -mf   # with @amphion/orm
node lyre.ts migrate              # with @amphion/database
```

Packages add their own commands: `route:list` comes with `@amphion/http`, the `migrate` and `db:*` commands with `@amphion/database`, `make:model` and `make:factory` with `@amphion/orm`.

Every command accepts `--json` for scripts and AI agents.

See the guide: [the lyre console](https://github.com/amphionjs/amphion/blob/master/docs/guide/console.md), [generators](https://github.com/amphionjs/amphion/blob/master/docs/guide/generators.md) and [tinker](https://github.com/amphionjs/amphion/blob/master/docs/guide/tinker.md).

## Dependencies

Arguments are parsed with Node's built-in `util.parseArgs` and coloured with `util.styleText`. Interactive prompts use [@clack/prompts](https://github.com/bombshell-dev/clack), loaded only when a command asks a question.

## License

MIT

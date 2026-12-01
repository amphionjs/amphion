---
name: add-lyre-command
description: Add a built-in lyre command (the Amphion CLI, like Artisan) to a framework package, such as migrate in @amphion/database or a make:* generator. Use when asked to create, add or scaffold a lyre command or generator in packages/. For a command in an app, run `make:command` instead.
---

# Add a lyre command to a package

Read `packages/cli/AGENTS.md` first. A package adds its own commands; `@amphion/cli` never imports other packages.

1. **Dependency.** The package needs `"@amphion/cli": "workspace:^"` in `dependencies`. Check that the layer rule allows it (cli is in the transport layer), then run `pnpm install`.
2. **The command class.** Create `packages/<name>/src/commands/<command-name>.ts` with a default export:
   ```ts
   import { Command } from '@amphion/cli'

   export default class MigrateCommand extends Command {
     static signature = `migrate
       {--force : Run in production without asking}
       {--step : Run each migration in its own batch}`
     static description = 'Run the database migrations'
     static methods = { handle: [Migrator] } as const

     async handle(migrator: Migrator): Promise<number> {
       const ran = await migrator.run({ step: this.option('step') === true })
       if (this.wantsJson()) this.json({ ran })
       else for (const file of ran) this.info(`Migrated ${file}`)
       return 0
     }
   }
   ```
   - Laravel's name, options and behaviour (`AGENTS.md`: "Laravel is the reference").
   - No `override` on the static fields. Dependencies come through `static inject` / `static methods`.
   - **`--json`:** print one document with `this.json()` when `this.wantsJson()`.
   - **Prompts** need a safe default, or the command must work without them (`--force`).
   - **Failing:** `this.fail('message')`, or return an exit code.
   - **Errors:** stable `E_*` codes with a hint (root `AGENTS.md`, "Errors").
   - **Generators:** extend `GeneratorCommand` and use `writeFromStub()`, adding the stub to that package (see `packages/cli/src/commands/make-controller.ts`). Edits to existing app files go through the `insert.ts` helpers or the same idempotent pattern.
3. **Register it** in the package's service provider, as a lazy loader so servers never load command code:
   ```ts
   commands: readonly CommandEntry[] = [() => import('./commands/migrate.ts')]
   ```
   The field is duck-typed (`import type { CommandEntry } from '@amphion/cli'`), as `HttpServiceProvider` shows.
4. **Tests** in `packages/<name>/test/commands.test.ts`, through `Lyre.call(app, 'migrate --json')`, which returns `{ exitCode, output, errorOutput }`. Pass `prompter: new FakePrompter({...})` to answer prompts. Cover the text output, `--json`, and each error path. See `packages/http/test/commands.test.ts`.
5. **Try it** in the playground: `pnpm --filter playground lyre <command>` and `... --json`.
6. **Docs.** Add the command to the package's guide page, and to the table in `docs/guide/console.md` (or `generators.md` for `make:*`).
7. **Check:** `pnpm --filter @amphion/<name> typecheck`, `pnpm test packages/<name>`, then the full `pnpm typecheck`, `pnpm lint` and `pnpm test`.

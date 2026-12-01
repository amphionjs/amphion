# @amphion/cli: rules for agents

The lyre command kernel. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Laravel's command API.** `static signature` (Artisan syntax), `static description`, `handle()`, `this.argument()`, `this.option()`, `this.info()`... New methods take Laravel's name and behaviour. `Command` declares no static fields, so subclasses write `static signature = ...` without `override`; the kernel reads them through `CommandClass`.
2. **Every command supports `--json`.** A command that prints data checks `this.wantsJson()` and prints one document with `this.json()`. In JSON mode stdout carries only that document; `Output` sends messages to stderr. Errors become `{ error: { code, message, help } }`.
3. **No prompt without a fallback.** With no terminal or `--no-interaction`, the `NonInteractivePrompter` returns the default or throws `E_PROMPT_NON_INTERACTIVE`. Give prompts a default when there is a safe one. `@clack/prompts` is imported only when a question is asked.
4. **Stubs follow the root rules**, because generated code is what users copy: `static inject` / `static methods`, `import type`, `.ts` extensions. Generated files must type-check (`apps/playground/tests/lyre.test.ts` checks the resource controller). Stubs live in `src/stubs.ts` as strings, since the package ships only `dist/`.
5. **Edits to app files are idempotent and never guess.** `insert.ts` changes `bootstrap/providers.ts` and `types/config.ts` only at a known anchor, keeps imports sorted the way Biome does, never adds an entry twice, and returns `undefined` when the anchor is missing so the command prints the line to add by hand.
6. **Generators never write outside the app.** Names go through `parseClassName()`, which refuses `..` and anything that is not an identifier (`E_INVALID_NAME`). Existing files need `--force` (`E_FILE_EXISTS`).
7. **Packages add their own commands** through their provider's `commands` field, with lazy loaders (`() => import('./commands/x.ts')`), so the HTTP server never loads command code. `@amphion/cli` itself depends only on core and encryption.
8. **Console mode.** The kernel calls `app.setRunningInConsole()` before `boot()`. Providers check `app.runningInConsole()` to skip server-only work, never to change behaviour a command relies on.
9. **Never print secrets.** `key:generate` prints a key only with `--show`; `env:check` reports names and states, never values.

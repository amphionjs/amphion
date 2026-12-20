# Generators

The `make:*` commands write new classes from stubs, so every file starts out following Amphion's conventions. Prefer them to writing boilerplate by hand; this goes for AI agents too.

```bash
node lyre.ts make:controller Posts --resource
```

```text
Controller [app/Http/Controllers/PostsController.ts] created successfully.
```

| Command | Writes | Options |
| --- | --- | --- |
| `make:controller Posts` | `app/Http/Controllers/PostsController.ts` | `-r, --resource` (seven actions), `--api` (five actions), `-i, --invokable` (`handle()`) |
| `make:middleware EnsureTokenIsValid` | `app/Http/Middleware/EnsureTokenIsValid.ts` | |
| `make:request StorePostRequest` | `app/Http/Requests/StorePostRequest.ts` (a [Form Request](./validation)) | |
| `make:rule Uppercase` | `app/Rules/Uppercase.ts` (a [validation rule](./validation#custom-rules)) | |
| `make:exception PaymentDeclined` | `app/Exceptions/PaymentDeclined.ts`, with the code `E_PAYMENT_DECLINED` | |
| `make:command SendEmails` | `app/Console/Commands/SendEmails.ts`, named `app:send-emails` | `--command=mail:send` |
| `make:provider RiakServiceProvider` | `app/Providers/RiakServiceProvider.ts`, added to `bootstrap/providers.ts` | |
| `make:config mail` | `config/mail.ts`, typed in `types/config.ts` | |
| `make:test Users` | `tests/Feature/Users.test.ts` (Vitest) | `-u, --unit` (`tests/Unit/`) |

Every generator also accepts these options:
- `--force` overwrites an existing file. Without it, the generator stops with `E_FILE_EXISTS` and leaves the file alone.
- `--json` prints the files it wrote: `{ "created": ["app/Http/Controllers/PostsController.ts"] }`.

## Names

- **Case.** Names become StudlyCase: `send-emails` becomes `SendEmails`. A name that is already valid and starts with a capital is kept as typed, so `APIController` stays `APIController`.
- **Folders.** A `/` creates subfolders: `make:controller Admin/Users` writes `app/Http/Controllers/Admin/UsersController.ts`.
- **The Controller suffix.** `make:controller` adds `Controller` when it is missing. The other generators keep the name as given, as Laravel does.
- **Invalid names.** A name that cannot be a class name, or that climbs out of the folder (`../`), stops with `E_INVALID_NAME`.

## Files generators keep up to date

Two generators also edit an existing file, so a new provider or config file works right away:
- **`make:provider`** adds the import and the class to the `export default [...]` list in `bootstrap/providers.ts`.
- **`make:config`** adds `import type mail from '#config/mail.ts'` and `mail: typeof mail` to the `ConfigRegistry` augmentation in `types/config.ts`, so `config('mail.from')` is typed. It creates `types/config.ts` if there is none.

Imports go in sorted order, and running a generator again never adds an entry twice. If the file does not have the expected shape, the generator prints the line to add by hand instead of guessing.

## Customising the stubs

```bash
node lyre.ts stub:publish
```

This copies every stub into `stubs/` (`controller.stub`, `controller.resource.stub`, `request.stub`, ...). Generators use your copy when one exists, so you can change what new files look like for the whole team. Placeholders such as `{{ className }}` are filled in when the file is written. `stub:publish --force` restores the built-in versions.

## Generators added by packages

Each package adds the generators for its own classes:
- `make:migration` and `make:seeder` come with `@amphion/database` ([migrations](./migrations), [seeding](./seeding));
- `make:model` (with `-m`, `-f`, `-s`, `-c`, `-r`, `--api` and `-a`) and `make:factory` come with `@amphion/orm` ([models](./eloquent#defining-models), [factories](./eloquent-factories));
- `make:session-table` comes with `@amphion/session` ([sessions](./session#drivers));
- `make:rate-limit-table` comes with `@amphion/database` ([rate limiting](./rate-limiting#stores));
- `install:api` (the `personal_access_tokens` migration) comes with `@amphion/auth` ([API tokens](./api-tokens#setup));
- `make:policy` (with `--model`) comes with `@amphion/authorization` ([policies](./authorization#policies));
- `make:inertia-middleware` (the app's `HandleInertiaRequests`) comes with `@amphion/inertia` ([shared data](./frontend#shared-data)).

`stub:publish` copies their stubs too. Planned, with the packages that need them:
- `make:event`, `make:listener` and `make:job` in v0.6, with events and queues;
- `make:mail` and `make:notification` in v0.7, with mail and notifications.

## Errors

| Code | Meaning |
| --- | --- |
| `E_FILE_EXISTS` | The file is already there. Pass `--force` to overwrite it |
| `E_INVALID_NAME` | The name cannot be a class or file name |

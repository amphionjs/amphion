# create-amphion

## 0.5.0

### Minor Changes

- New apps come with a frontend: React pages through Inertia, built by Vite (`npm run dev` starts it next to the app, `npm run build` builds the pages and the server-side rendering bundle), with a welcome page, the root view, `HandleInertiaRequests`, translations and static files from `public/`.

## 0.4.0

### Minor Changes

- New apps use Amphion v0.4: the framework's own validator (`v` schemas with Laravel's rules) and its own development error page.

## 0.3.0

### Minor Changes

- New apps come with authentication: a `User` model that can log in, sessions, password hashing, gates and policies, Laravel 11's users, password reset and sessions tables, and a seeded test user.

## 0.2.0

### Minor Changes

- New apps include the database and the ORM: `config/database.ts` (SQLite by default), the `DB_*` variables, `database/` folders with a `DatabaseSeeder`, the `#database/*` import, and Faker for factories.

## 0.1.0

### Minor Changes

- Creates a working Amphion app on the v0.1 framework packages: routes, a lyre CLI, typed config and env, a generated APP_KEY and an example test.

## 0.0.2

### Patch Changes

- 0a5e6e9: Point the repository, homepage and issue links to github.com/amphionjs/amphion (branch master).

# create-amphion

Create a new [Amphion](https://github.com/amphionjs/amphion) app. Amphion is a TypeScript-first Node.js framework with the developer experience of Laravel.

```bash
npm create amphion@latest my-app
cd my-app
npm install
node lyre.ts migrate
npm run dev
```

This creates a `my-app` folder with a working app:
- **Code:** routes, a service provider, typed config and env, the `lyre` command line (`node lyre.ts list`) and a Vitest test.
- **Key:** a `.env` with a fresh `APP_KEY`.
- **Users:** a `User` model, Laravel 11's users, password reset and sessions migration, and a seeder with `test@example.com` (password `password`).

It needs Node.js 24 or newer. The app runs its `.ts` files directly, with no build step.

> **Status: alpha (v0.4).** Apps get the container, configuration, HTTP, validation (Amphion's own validator since v0.4), the `lyre` CLI, the database (SQLite by default), the ORM, and authentication: a `User` that can log in, sessions with CSRF protection, password hashing, gates and policies. Login pages and views come in later releases.

## License

MIT

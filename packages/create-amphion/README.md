# create-amphion

Create a new [Amphion](https://github.com/amphionjs/amphion) app. Amphion is a TypeScript-first Node.js framework with the developer experience of Laravel.

```bash
npm create amphion@latest my-app
cd my-app
npm install
node lyre.ts migrate
npm run dev        # the app and Vite's dev server, on http://localhost:3000
```

This creates a `my-app` folder with a working app:
- **Code:** routes, a service provider, typed config and env, the `lyre` command line (`node lyre.ts list`) and a Vitest test.
- **Key:** a `.env` with a fresh `APP_KEY`.
- **Users:** a `User` model, Laravel 11's users, password reset and sessions migration, and a seeder with `test@example.com` (password `password`).
- **Frontend:** React pages through Inertia (`resources/js/pages/Welcome.tsx`), the root view (`resources/views/app.ts`), the `HandleInertiaRequests` middleware, and Vite: `npm run dev` starts its dev server next to the app, `npm run build` builds the pages and the server-side rendering bundle. Files in `public/` are served as they are.

It needs Node.js 24 or newer. The server runs its `.ts` files directly, with no build step; only the React pages go through Vite.

> **Status: alpha (v0.5).** Apps get the container, configuration, HTTP, validation, the `lyre` CLI, the database (SQLite by default), the ORM, authentication (a `User` that can log in, sessions with CSRF protection, password hashing, gates and policies), and since v0.5 a frontend: React pages through Inertia with server-side rendering, Vite, and translations. Login pages come with the starter kits (v0.9).

## License

MIT

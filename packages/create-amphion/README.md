# create-amphion

Create a new [Amphion](https://github.com/amphionjs/amphion) app. Amphion is a TypeScript-first Node.js framework with the developer experience of Laravel.

```bash
npm create amphion@latest my-app
cd my-app
npm install
npm run dev
```

This creates a `my-app` folder with a working app:
- **Code:** routes, a service provider, typed config and env, the `lyre` command line (`node lyre.ts list`) and a Vitest test.
- **Key:** a `.env` with a fresh `APP_KEY`.

It needs Node.js 24 or newer. The app runs its `.ts` files directly, with no build step.

> **Status: pre-alpha (v0.2).** Apps get the container, configuration, HTTP, validation, the `lyre` CLI, the database (SQLite by default) and the ORM. Auth and views come in later releases.

## License

MIT

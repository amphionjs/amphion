# Amphion app

An [Amphion](https://github.com/amphionjs/amphion) application: a TypeScript-first Node.js framework with the developer experience of Laravel.

```bash
npm run dev            # serve on http://localhost:3000 with Vite, restarting when files change
npm run build          # build the pages for production (public/build and bootstrap/ssr)
node lyre.ts list      # every lyre command
node lyre.ts make:controller Posts --resource
node lyre.ts make:model Post -mf   # a model, its migration and its factory
node lyre.ts migrate   # SQLite by default (database/database.sqlite); see config/database.ts
node lyre.ts db:seed   # a test user: test@example.com, password "password"
npm test               # Vitest
npm run typecheck      # tsc, for the server and the pages
node lyre.ts lang:publish   # copy the English messages into lang/en to change them
```

Read the guide at https://github.com/amphionjs/amphion/tree/master/docs/guide.

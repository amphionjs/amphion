# Amphion app

An [Amphion](https://github.com/amphionjs/amphion) application: a TypeScript-first Node.js framework with the developer experience of Laravel.

```bash
npm run dev            # serve on http://localhost:3000, restarting when files change
node lyre.ts list      # every lyre command
node lyre.ts make:controller Posts --resource
node lyre.ts make:model Post -mf   # a model, its migration and its factory
node lyre.ts migrate   # SQLite by default (database/database.sqlite); see config/database.ts
node lyre.ts db:seed   # a test user: test@example.com, password "password"
npm test               # Vitest
npm run typecheck      # tsc --noEmit
```

Read the guide at https://github.com/amphionjs/amphion/tree/master/docs/guide.

# @amphion/vite

[Vite](https://vite.dev) for Amphion apps, like `laravel-vite-plugin` and Laravel's `@vite` directive: a Vite plugin (`@amphion/vite/plugin`) that builds into `public/build` and `bootstrap/ssr` and writes the dev server's hot file, and a `Vite` service that prints the script, style and preload tags of each entry, from the dev server or the build manifest, with the response's CSP nonce.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
// vite.config.ts
import amphion from '@amphion/vite/plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [amphion({ input: 'resources/js/app.tsx', ssr: 'resources/js/ssr.tsx' }), react()],
})
```

`node lyre.ts serve` starts Vite's dev server next to the app, and the dev server is allowed by the Content Security Policy only while it runs.

Read the guide: [Vite](https://github.com/amphionjs/amphion/blob/master/docs/guide/vite.md).

> **Status: alpha.** Not released yet: first release in v0.5.

## License

MIT

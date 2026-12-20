# Vite

[Vite](https://vite.dev) builds the app's pages, scripts and styles. `@amphion/vite` connects it to the server, as `laravel-vite-plugin` and the `@vite` directive do for Laravel: a Vite plugin, and a `Vite` service that prints the right tags.

```ts
// vite.config.ts
import amphion from '@amphion/vite/plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [amphion({ input: 'resources/js/app.tsx', ssr: 'resources/js/ssr.tsx' }), react()],
})
```

## Development

`npm run dev` (`node lyre.ts serve`) starts Vite's dev server next to the app when `vite.config.ts` exists (`--no-vite` to skip it), and stops both on Ctrl+C. The plugin writes the dev server's URL to `public/hot`; while that file exists, the tags point at the dev server, so changes show up at once (hot module replacement). A change to server code (`app/`, `routes/`, `lang/`, `config/`, `resources/views/`) reloads the browser once the restarted server listens again: `ViteServiceProvider` tells the dev server when the app's HTTP server starts listening (outside production and tests), so the browser never reloads into a server that is still starting.

The dev server's origin is added to the Content Security Policy only while it runs, and never in production.

## Production

```bash
npm run build   # vite build && vite build --ssr
```

- `vite build` writes hashed files and `manifest.json` to `public/build`. The server reads the manifest and prints the files of each entry, with `modulepreload` links for its imports and the CSS of every chunk.
- `vite build --ssr` writes `bootstrap/ssr/ssr.js`, which Inertia uses to render pages on the server ([Frontend](./frontend.md#server-side-rendering)).

Without a build and without the dev server, the tags throw `E_VITE_MANIFEST_MISSING`, with the fix: run `vite build`, or `node lyre.ts serve`.

## In the root view

```ts
import { resolve } from '@amphion/core'
import { Vite } from '@amphion/vite'

export function assets(): string {
  const vite = resolve(Vite)
  return [
    vite.reactRefresh(), // the React Refresh preamble, only with the dev server
    vite.tags(['resources/js/app.tsx']), // scripts, styles, preloads
    vite.asset('resources/images/logo.png'), // the URL of one file
  ].join('\n')
}
```

Every script tag carries the response's CSP nonce, and a `<meta property="csp-nonce">` tag tells Vite's client the nonce for the styles it injects in development. `vite.manifestHash()` is a hash of the build, Inertia's default asset version.

## Tests

`app.make(Vite).withoutVite()` prints no tags and needs no build, like Laravel's `withoutVite()`. The new app's `tests/Feature/Home.test.ts` calls it.

## Files in `public/`

`public/` is served by `ServeStaticFiles`, global middleware of `@amphion/http`, so an app needs no separate web server:

- `GET` and `HEAD` only, for paths whose last segment has a dot (`/robots.txt`, `/build/assets/app-4f2a.js`); other requests go to the router without touching the disk;
- never a dotfile (`/.env`; `/.well-known/` is the one dot folder served), a `..` segment, an encoded slash, or a file a symlink leads out of `public/`;
- `ETag` and `Last-Modified` with `304 Not Modified`, and a year of caching (`immutable`) for `public/build`, whose names change with their content.

`static: false` in `config/http.ts` turns it off (when a CDN or Nginx serves the files), `static: { root: 'dist' }` serves another folder, and `static: { immutable: ['/build/', '/fonts/'] }` lists the folders cached for a year.

## Options of the plugin

| Option | Default | What it does |
| --- | --- | --- |
| `input` | required | The entry points |
| `ssr` | none | The SSR entry, for `vite build --ssr` |
| `publicDirectory` | `public` | The app's public folder (Vite's own `publicDir` is turned off) |
| `buildDirectory` | `build` | The build folder inside it |
| `ssrOutputDirectory` | `bootstrap/ssr` | Where the SSR bundle goes |
| `hotFile` | `public/hot` | The dev server's URL file |
| `refresh` | `true` | Folders whose changes reload the browser |
| `refreshDelay` | `1000` | For a change the server does not restart for (a translation no request has loaded yet): milliseconds to wait for the server's ready call before reloading anyway, once it answers |

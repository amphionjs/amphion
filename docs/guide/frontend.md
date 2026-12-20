# Frontend: Inertia and React

Amphion's pages are React components, rendered through [Inertia](https://inertiajs.com): the routes and controllers stay on the server, as in a classic app, and each page is a component that gets its data as props. There is no API to write for your own pages, and no client-side router. Laravel's adapter is the model: the same helpers, middleware and protocol (Inertia v3), through `@amphion/inertia`.

New apps (`npm create amphion`) come set up: Vite, React, `resources/js/app.tsx`, `resources/views/app.ts` and the `HandleInertiaRequests` middleware.

## A page

A route returns `inertia(component, props)`:

```ts
// app/Http/Controllers/UsersController.ts
import type { HttpContext } from '@amphion/http'
import { inertia } from '@amphion/inertia'

export default class UsersController {
  index(ctx: HttpContext) {
    return inertia('Users/Index', {
      users: [{ id: 1, name: 'Ada' }],
      search: String(ctx.request.query('search') ?? ''),
    })
  }
}
```

The component is `resources/js/pages/Users/Index.tsx`. Its props are read from the controller with `InferPageProps`, so they are written once and checked by `tsc` (`npm run typecheck`):

```tsx
import type { InferPageProps } from '@amphion/inertia'
import type UsersController from '#app/Http/Controllers/UsersController.ts'

type Props = InferPageProps<typeof UsersController, 'index'>

export default function Index({ users, search }: Props) {
  return <ul>{users.map((user) => <li key={user.id}>{user.name}</li>)}</ul>
}
```

The import is type-only, so the browser bundle never contains server code. An action that may also redirect is fine: only its `inertia()` result counts. Functions are resolved (`count: () => 1` is a `number`), and `optional()` and `defer()` props are optional.

**Server code never imports `.tsx` files.** Node runs `.ts` by stripping types and cannot run JSX; the pages go through Vite. The server only imports type declarations from the pages' side, never the other way round.

What a page receives is sent to the browser as JSON: pass plain data (or models, which serialize with `toJSON()`, hiding `hidden` attributes), never secrets.

## The first visit and the next ones

The first request gets an HTML document, the root view, with the page object (component, props, URL, version) in a `<script type="application/json">` element. After that, links (`<Link href="/users">`) and forms ask for the page object as JSON (`X-Inertia`), and Inertia swaps the component without reloading the page.

Validation works as in a classic form: a failed `request.validate()` redirects back, and the errors arrive in the `errors` prop (the first message per field), which `useForm()` exposes as `form.errors`. A `302` after `PUT`, `PATCH` or `DELETE` becomes `303`, so the browser follows it with `GET`.

## The root view

`resources/views/app.ts` is the document around every page, like Laravel's `app.blade.php`. It is a plain `.ts` module that default-exports a function:

```ts
// resources/views/app.ts
import { app, resolve } from '@amphion/core'
import { html } from '@amphion/http'
import type { RootViewData } from '@amphion/inertia'
import { Vite } from '@amphion/vite'

export default ({ page, head, body }: RootViewData) => {
  const vite = resolve(Vite)
  return html`<!doctype html>
<html lang="${app().getLocale()}">
<head>
<meta charset="utf-8">
${head.value === '' ? html`<title>My app</title>` : head}
${vite.reactRefresh()}
${vite.tags(['resources/js/app.tsx', `resources/js/pages/${page.component}.tsx`])}
</head>
<body>${body}</body>
</html>`
}
```

`html` escapes every value it is given (see [Responses](./responses.md#html)). `head` holds the server-rendered `<title>` and meta tags, and `body` the page object and the root element. A page can use another root view: `inertia('Admin/Dashboard').rootView('admin')`. `withViewData({ title })` passes values to the root view only.

## Shared data

`app/Http/Middleware/HandleInertiaRequests.ts` extends Laravel's middleware of the same name. It is in the `web` group (`bootstrap/app.ts`), and `share()` returns the props every page gets:

```ts
// app/Http/Middleware/HandleInertiaRequests.ts
import type { HttpContext } from '@amphion/http'
import { HandleInertiaRequests as Middleware } from '@amphion/inertia'

export default class HandleInertiaRequests extends Middleware {
  override rootView = 'app'

  override async share(ctx: HttpContext) {
    return {
      ...(await super.share(ctx)),
      auth: async () => ({ user: (await ctx.auth.user()) ?? null }),
      flash: () => ({ status: ctx.session.get('status', null) }),
    }
  }
}
```

Keep `super.share()`: it shares `errors`. A function is called only when the page is sent. `ctx.inertia.share('key', value)` (or `Inertia.share()`) adds a prop for the rest of the request. `node lyre.ts make:inertia-middleware` writes the class.

`version()` is the asset version. It defaults to a hash of Vite's build manifest: after a deploy, a visit from an old page gets `409` and the client reloads the page with the new scripts (flash data survives the reload).

## Props that load differently

Laravel's prop helpers, from `@amphion/inertia` (or the `Inertia` facade):

```ts
import { always, deepMerge, defer, inertia, merge, once, optional } from '@amphion/inertia'

export function dashboard() {
  return inertia('Dashboard', {
    // Only when a partial reload asks for it: router.reload({ only: ['report'] }).
    report: optional(() => ({ rows: [] as number[] })),
    // Left out of the first visit, loaded right after the page shows (one request per group).
    stats: defer(async () => ({ visits: 42 }), 'sidebar'),
    // On every response, partial reloads included.
    locale: always('en'),
    // Appended to what the client has on partial reloads (infinite lists); matched by id.
    posts: merge([{ id: 1 }]).matchOn('id'),
    settings: deepMerge({ theme: { dark: true } }),
    // Sent until the client has it; it keeps the value across visits.
    plans: once(() => ['basic', 'pro'], { expiresAt: 24 * 60 * 60 * 1000 }),
  })
}
```

Partial reloads (`only`, `except`, dot paths such as `auth.user`) resolve only the props they ask for; functions of the other props are never called.

## Server-side rendering

By default, the first visit of each page is rendered on the server, **in the app's own process**: Amphion imports `bootstrap/ssr/ssr.js` (built by `vite build --ssr` from `resources/js/ssr.tsx`) and calls its default export with the page. Laravel needs a separate Node server because PHP cannot run React; Amphion is Node, so there is no extra process and no HTTP hop.

- In development, while Vite's dev server runs, pages render in the browser (as in Laravel).
- Without a build, or when rendering throws, the page renders in the browser and the error is reported.
- To render elsewhere (to isolate it, or scale it apart), set `ssr.url` in `config/inertia.ts` and run `node lyre.ts inertia:start-ssr` (Inertia's own server, `@inertiajs/react/server`). When it does not answer, pages render in the browser.

```ts
// config/inertia.ts
import type { InertiaConfig } from '@amphion/inertia'

export default {
  ssr: { enabled: true, bundle: 'bootstrap/ssr/ssr.js' },
  history: { encrypt: false },
} satisfies InertiaConfig
```

`resources/js/ssr.tsx` default-exports `(page) => createInertiaApp({ page, render: renderToString, … })`. Code that needs the browser (`window`, `document`) belongs in effects, or in Inertia's `<WhenMounted>`.

## Redirects outside the app, and history

- `location(url)` (or `Inertia.location()`) makes the client load the URL itself: a payment page, a file download. Other requests get a normal redirect.
- `history: { encrypt: true }`, or `inertia(...).encryptHistory()`, encrypts the page in the browser's history; `Inertia.clearHistory()` (after logout) clears it, also across a redirect.

## Content Security Policy

Pages work under the default policy, which allows no inline script: the page object is a JSON script (data, never run), and the scripts the root view prints carry the response's nonce (see [CORS and security headers](./security-headers.md#nonces)). Set `nonce` in `createInertiaApp()` from the `<meta property="csp-nonce">` tag so Inertia's progress bar can add its style. Avoid inline `style={…}` attributes in server-rendered markup: the policy blocks them until the page hydrates.

## Errors

| Code | Meaning |
| --- | --- |
| `E_INERTIA_ROOT_VIEW` | The root view `resources/views/<name>.ts` does not exist, or its default export is not a function |
| `E_INERTIA_SSR` | Server-side rendering failed (the bundle, its `render` export, or the SSR server). It is reported, and the page renders in the browser |
| `E_NO_REQUEST_SCOPE` | The `Inertia` facade was used outside a request |
| `E_VITE_MANIFEST_MISSING` | No build and no dev server ([Vite](./vite.md)) |

Next: [Vite](./vite.md) and [Localization](./localization.md).

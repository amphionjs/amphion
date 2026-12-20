// The document around every page, like Laravel's resources/views/app.blade.php. A .ts module:
// server code never imports .tsx (Node strips types, not JSX).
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
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${head.value === '' ? html`<title>Amphion Playground</title>` : head}
${vite.reactRefresh()}
${vite.tags(['resources/js/app.tsx', `resources/js/pages/${page.component}.tsx`])}
</head>
<body>
${body}
</body>
</html>`
}

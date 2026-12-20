// The server entry, built by `vite build --ssr` into bootstrap/ssr/ssr.js. Amphion imports it and
// calls this function in its own process for each first visit (config/inertia.ts).
import { createInertiaApp, type ResolvedComponent } from '@inertiajs/react'
import type { PageObject } from '@amphion/inertia'
import { renderToString } from 'react-dom/server'

const pages = import.meta.glob<{ default: ResolvedComponent }>('./pages/**/*.tsx', { eager: true })

export default function render(page: PageObject) {
  return createInertiaApp({
    page: page as never,
    render: renderToString,
    resolve: (name) => {
      const found = pages[`./pages/${name}.tsx`]
      if (found === undefined) throw new Error(`Page not found: ${name}`)
      return found.default
    },
    setup: ({ App, props }) => <App {...props} />,
    title: (title) => (title ? `${title} · Amphion Playground` : 'Amphion Playground'),
  })
}

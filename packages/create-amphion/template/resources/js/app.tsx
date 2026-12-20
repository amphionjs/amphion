// The browser entry: Inertia finds the page component by name and renders it, or hydrates the
// markup the server rendered (bootstrap/ssr/ssr.js).
import '../css/app.css'
import { createInertiaApp, type ResolvedComponent } from '@inertiajs/react'
import { createRoot, hydrateRoot } from 'react-dom/client'

const pages = import.meta.glob<{ default: ResolvedComponent }>('./pages/**/*.tsx')
// The response's CSP nonce, for the style Inertia's progress bar adds.
const nonce = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce ?? ''

void createInertiaApp({
  resolve: async (name) => {
    const page = pages[`./pages/${name}.tsx`]
    if (page === undefined) throw new Error(`Page not found: ${name}`)
    return (await page()).default
  },
  setup({ el, App, props }) {
    if (el.dataset.serverRendered === 'true') hydrateRoot(el, <App {...props} />)
    else createRoot(el).render(<App {...props} />)
  },
  title: (title) => (title ? `${title} · Amphion` : 'Amphion'),
  nonce,
})

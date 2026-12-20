// A stand-in for what `vite build --ssr` makes from resources/js/ssr.tsx.
export default async (page) => {
  if (page.component === 'Broken') throw new Error('window is not defined')
  const json = JSON.stringify(page).replace(/</g, '\\u003c')
  return {
    head: [`<title data-inertia>${page.component}</title>`],
    body: `<script data-page="app" type="application/json">${json}</script><div data-server-rendered="true" id="app"><h1>${page.component}</h1></div>`,
  }
}

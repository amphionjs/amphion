// Routes for browsers. They run in the `web` middleware group.
import { Route } from '@amphion/http'
import { inertia } from '@amphion/inertia'

// resources/js/pages/Welcome.tsx, rendered by React through Inertia.
Route.get('/', () => inertia('Welcome', { nodeVersion: process.versions.node })).name('home')

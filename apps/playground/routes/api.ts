// Routes for API clients. They run in the `api` middleware group, under /api.
import { Route } from '@amphion/http'

Route.get('/status', () => ({ status: 'ok' })).name('api.status')

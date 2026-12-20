import { HttpServer } from '@amphion/http'
import { Vite } from '@amphion/vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '#bootstrap/app.ts'

let base: string

beforeAll(async () => {
  await app.boot()
  // Like Laravel's withoutVite(): the pages need no `npm run build` to be tested.
  app.make(Vite).withoutVite()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${port}`
})

afterAll(() => app.terminate())

describe('the home page', () => {
  it('returns a successful response', async () => {
    const response = await fetch(`${base}/`)
    expect(response.status).toBe(200)
    // The page is an Inertia page object in the HTML, rendered by React in the browser.
    expect(await response.text()).toContain('"component":"Welcome"')
  })
})

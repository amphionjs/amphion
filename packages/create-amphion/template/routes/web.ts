// Routes for browsers. They run in the `web` middleware group.
import { Route } from '@amphion/http'

Route.get(
  '/',
  () => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Amphion</title></head>
  <body>
    <h1>Welcome to Amphion</h1>
    <p>Edit routes/web.ts to change this page. Run <code>node lyre.ts list</code> to see what lyre can do.</p>
  </body>
</html>
`,
).name('home')

import { Head } from '@inertiajs/react'

// The props come from routes/web.ts (nodeVersion) and HandleInertiaRequests (appName). Pages of
// a controller take them from it: InferPageProps<typeof PostsController, 'index'>.
type Props = { nodeVersion: string; appName: string }

export default function Welcome({ nodeVersion, appName }: Props) {
  return (
    <main>
      <Head title="Welcome" />
      <h1>Welcome to {appName}</h1>
      <p>
        Edit <code>resources/js/pages/Welcome.tsx</code> to change this page, and{' '}
        <code>routes/web.ts</code> for its route. Run <code>node lyre.ts list</code> to see what
        lyre can do.
      </p>
      <p className="muted">Node.js {nodeVersion}</p>
    </main>
  )
}

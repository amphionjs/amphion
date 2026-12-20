import { Link } from '@inertiajs/react'
import Layout from '../components/Layout.tsx'
import { useShared } from '../types.ts'

// The home page links every page, so a crawler (the OWASP ZAP scan) finds them all. Inertia
// pages use <Link>; the others (plain text, JSON) are ordinary links, loaded in full.
export default function Home({ greeting }: { greeting: string }) {
  const { t } = useShared()
  const pages: [href: string, label: string][] = [
    ['/register', t.home.register],
    ['/login', t.home.login],
    ['/forgot-password', t.home.forgot],
    ['/dashboard', t.home.dashboard],
    ['/user/security', t.home.security],
  ]
  const others: [href: string, label: string][] = [
    ['/counter', t.home.counter],
    ['/visits', t.home.visits],
    ['/api/status', t.home.api],
    ['/api/posts', t.home.posts],
  ]
  return (
    <Layout title={t.home.title} lead={greeting} size="wide">
      <ul className="tiles">
        {pages.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="tile">
              <span className="label">{label}</span>
              <code>{href}</code>
            </Link>
          </li>
        ))}
        {others.map(([href, label]) => (
          <li key={href}>
            <a href={href} className={href.startsWith('/api/') ? 'tile api' : 'tile'}>
              <span className="label">{label}</span>
              <code>{href}</code>
            </a>
          </li>
        ))}
      </ul>
    </Layout>
  )
}

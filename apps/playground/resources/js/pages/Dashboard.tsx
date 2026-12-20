import { Link } from '@inertiajs/react'
import Layout from '../components/Layout.tsx'
import { useShared } from '../types.ts'

export default function Dashboard({ greeting }: { greeting: string }) {
  const { t } = useShared()
  return (
    <Layout title={t.dashboard.title} lead={greeting} size="wide">
      <ul className="tiles">
        <li>
          <Link href="/user/security" className="tile">
            <span className="label">{t.nav.security}</span>
            <code>/user/security</code>
          </Link>
        </li>
      </ul>
    </Layout>
  )
}

import { Head, Link, router, usePage } from '@inertiajs/react'
import type { ReactNode } from 'react'
import { useShared } from '../types.ts'

/** The brand mark: a lyre (Amphion's instrument, and the CLI's name). Also public/favicon.svg. */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b55e8" />
          <stop offset="1" stopColor="#3a34b8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#mark-bg)" />
      <g fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
        <path d="M10 6.5c-3.5 4.5-2.5 10.5 2 13M22 6.5c3.5 4.5 2.5 10.5-2 13" />
        <path d="M9 10.5h14" />
        <path d="M14 10.5v9M16 10.5v9M18 10.5v9" strokeWidth="1.25" />
      </g>
      <rect x="10.5" y="19.5" width="11" height="5" rx="1.5" fill="#e0ac4f" />
    </svg>
  )
}

/**
 * The page around every page: navigation, the language switcher and the flashed status.
 * `narrow` pages (the forms) sit in a card; `wide` pages lay out their own content.
 */
export default function Layout({
  title,
  lead,
  size = 'narrow',
  children,
}: {
  title: string
  lead?: ReactNode
  size?: 'narrow' | 'wide'
  children: ReactNode
}) {
  const { auth, flash, locale, locales, t } = useShared()
  const path = usePage().url.split('?')[0]
  const current = (href: string) => (path === href ? ('page' as const) : undefined)

  const header = (
    <>
      <h1>{title}</h1>
      {lead ? <p className="lead">{lead}</p> : null}
    </>
  )
  const status = flash.status ? (
    <p className="status" role="status">
      {flash.status}
    </p>
  ) : null

  return (
    <>
      <Head title={title} />
      <header className="site-header">
        <div className="inner">
          <Link href="/" className="brand">
            <Mark />
            <span className="name">{t.app}</span>
          </Link>
          <nav>
            {auth.user ? (
              <>
                <Link href="/dashboard" aria-current={current('/dashboard')}>
                  {t.nav.dashboard}
                </Link>
                <Link href="/user/security" aria-current={current('/user/security')}>
                  {t.nav.security}
                </Link>
                <Link href="/logout" method="post" as="button">
                  {t.nav.logout}
                </Link>
              </>
            ) : (
              <>
                <Link href="/login" aria-current={current('/login')}>
                  {t.nav.login}
                </Link>
                <Link href="/register" aria-current={current('/register')}>
                  {t.nav.register}
                </Link>
              </>
            )}
            <select
              aria-label={t.nav.language}
              value={locale}
              onChange={(event) => router.post('/locale', { locale: event.target.value })}
            >
              {locales.map((code) => (
                <option key={code} value={code}>
                  {code.toUpperCase()}
                </option>
              ))}
            </select>
          </nav>
        </div>
      </header>
      <main className={size}>
        {size === 'narrow' ? (
          <div className="card">
            <div className="page-header">{header}</div>
            {status}
            {children}
          </div>
        ) : (
          <>
            <div className="page-header">{header}</div>
            {status}
            {children}
          </>
        )}
      </main>
      <footer className="site-footer">{t.footer}</footer>
    </>
  )
}

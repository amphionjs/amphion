import { Link, useForm } from '@inertiajs/react'
import type { InferPageProps } from '@amphion/inertia'
import { type FormEvent, useState } from 'react'
import type AuthenticatedSessionController from '#app/Http/Controllers/Auth/AuthenticatedSessionController.ts'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { loginWithPasskey } from '../../passkeys.ts'
import { useShared } from '../../types.ts'

type Props = InferPageProps<typeof AuthenticatedSessionController, 'create'>

export default function Login({ github }: Props) {
  const { t } = useShared()
  const form = useForm({ email: '', password: '', remember: false })
  const [passkeyError, setPasskeyError] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/login', { onFinish: () => form.reset('password') })
  }
  const passkey = async () => {
    try {
      window.location.href = await loginWithPasskey()
    } catch (error) {
      setPasskeyError((error as Error).message)
    }
  }

  return (
    <Layout title={t.login.title}>
      <form onSubmit={submit}>
        <Field
          label={t.login.email}
          type="email"
          name="email"
          autoComplete="username webauthn"
          value={form.data.email}
          onChange={(event) => form.setData('email', event.target.value)}
          error={form.errors.email}
        />
        <Field
          label={t.login.password}
          type="password"
          name="password"
          autoComplete="current-password"
          value={form.data.password}
          onChange={(event) => form.setData('password', event.target.value)}
          error={form.errors.password}
        />
        <label className="check">
          <input
            type="checkbox"
            name="remember"
            checked={form.data.remember}
            onChange={(event) => form.setData('remember', event.target.checked)}
          />
          {t.login.remember}
        </label>
        <button type="submit" disabled={form.processing}>
          {t.login.submit}
        </button>
      </form>
      <p className="divider">{t.login.or}</p>
      <button type="button" className="secondary block" onClick={passkey}>
        {t.login.passkey}
      </button>
      {passkeyError ? <span className="error">{passkeyError}</span> : null}
      {/* A full page load: GitHub's login page is another site. */}
      {github ? (
        <p className="links">
          <a href="/auth/github/redirect">{t.login.github}</a>
        </p>
      ) : null}
      <p className="links muted">
        <Link href="/forgot-password">{t.login.forgot}</Link> · <Link href="/register">{t.login.register}</Link>
      </p>
    </Layout>
  )
}

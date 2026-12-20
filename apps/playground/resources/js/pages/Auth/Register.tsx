import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function Register() {
  const { t } = useShared()
  const form = useForm({ name: '', email: '', password: '', password_confirmation: '' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/register', { onFinish: () => form.reset('password', 'password_confirmation') })
  }
  return (
    <Layout title={t.register.title}>
      <form onSubmit={submit}>
        <Field
          label={t.register.name}
          name="name"
          autoComplete="name"
          value={form.data.name}
          onChange={(event) => form.setData('name', event.target.value)}
          error={form.errors.name}
        />
        <Field
          label={t.register.email}
          type="email"
          name="email"
          autoComplete="username"
          value={form.data.email}
          onChange={(event) => form.setData('email', event.target.value)}
          error={form.errors.email}
        />
        <Field
          label={t.register.password}
          type="password"
          name="password"
          autoComplete="new-password"
          value={form.data.password}
          onChange={(event) => form.setData('password', event.target.value)}
          error={form.errors.password}
        />
        <Field
          label={t.register.confirm}
          type="password"
          name="password_confirmation"
          autoComplete="new-password"
          value={form.data.password_confirmation}
          onChange={(event) => form.setData('password_confirmation', event.target.value)}
          error={form.errors.password_confirmation}
        />
        <button type="submit" disabled={form.processing}>
          {t.register.submit}
        </button>
        <p className="links muted">
          {t.register.already} <Link href="/login">{t.register.login}</Link>
        </p>
      </form>
    </Layout>
  )
}

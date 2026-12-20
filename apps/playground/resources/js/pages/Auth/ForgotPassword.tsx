import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function ForgotPassword() {
  const { t } = useShared()
  const form = useForm({ email: '' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/forgot-password')
  }
  return (
    <Layout title={t.forgot.title}>
      <p>{t.forgot.intro}</p>
      <form onSubmit={submit}>
        <Field
          label={t.forgot.email}
          type="email"
          name="email"
          autoComplete="username"
          value={form.data.email}
          onChange={(event) => form.setData('email', event.target.value)}
          error={form.errors.email}
        />
        <button type="submit" disabled={form.processing}>
          {t.forgot.submit}
        </button>
      </form>
    </Layout>
  )
}

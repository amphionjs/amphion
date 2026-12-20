import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function ConfirmPassword() {
  const { t } = useShared()
  const form = useForm({ password: '' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/confirm-password', { onFinish: () => form.reset('password') })
  }
  return (
    <Layout title={t.confirm.title}>
      <p>{t.confirm.intro}</p>
      <form onSubmit={submit}>
        <Field
          label={t.confirm.password}
          type="password"
          name="password"
          autoComplete="current-password"
          value={form.data.password}
          onChange={(event) => form.setData('password', event.target.value)}
          error={form.errors.password}
        />
        <button type="submit" disabled={form.processing}>
          {t.confirm.submit}
        </button>
      </form>
    </Layout>
  )
}

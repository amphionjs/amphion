import { useForm } from '@inertiajs/react'
import type { InferPageProps } from '@amphion/inertia'
import type { FormEvent } from 'react'
import type NewPasswordController from '#app/Http/Controllers/Auth/NewPasswordController.ts'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function ResetPassword({ token, email }: InferPageProps<typeof NewPasswordController, 'create'>) {
  const { t } = useShared()
  const form = useForm({ token, email, password: '', password_confirmation: '' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/reset-password', { onFinish: () => form.reset('password', 'password_confirmation') })
  }
  return (
    <Layout title={t.reset.title}>
      <form onSubmit={submit}>
        <Field
          label={t.reset.email}
          type="email"
          name="email"
          autoComplete="username"
          value={form.data.email}
          onChange={(event) => form.setData('email', event.target.value)}
          error={form.errors.email}
        />
        <Field
          label={t.reset.password}
          type="password"
          name="password"
          autoComplete="new-password"
          value={form.data.password}
          onChange={(event) => form.setData('password', event.target.value)}
          error={form.errors.password}
        />
        <Field
          label={t.reset.confirm}
          type="password"
          name="password_confirmation"
          autoComplete="new-password"
          value={form.data.password_confirmation}
          onChange={(event) => form.setData('password_confirmation', event.target.value)}
          error={form.errors.password_confirmation}
        />
        <button type="submit" disabled={form.processing}>
          {t.reset.submit}
        </button>
      </form>
    </Layout>
  )
}

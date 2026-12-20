import { useForm } from '@inertiajs/react'
import type { InferPageProps } from '@amphion/inertia'
import type { FormEvent } from 'react'
import type EmailVerificationController from '#app/Http/Controllers/Auth/EmailVerificationController.ts'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function VerifyEmail({ intro }: InferPageProps<typeof EmailVerificationController, 'notice'>) {
  const { t } = useShared()
  const form = useForm({})
  const submit = (event: FormEvent) => {
    event.preventDefault()
    form.post('/email/verification-notification')
  }
  return (
    <Layout title={t.verify.title}>
      <p>{intro}</p>
      <form onSubmit={submit}>
        <button type="submit" disabled={form.processing}>
          {t.verify.resend}
        </button>
      </form>
    </Layout>
  )
}

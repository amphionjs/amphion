import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import Field from '../../components/Field.tsx'
import Layout from '../../components/Layout.tsx'
import { useShared } from '../../types.ts'

export default function TwoFactorChallenge() {
  const { t } = useShared()
  const code = useForm({ code: '' })
  const recovery = useForm({ recovery_code: '' })
  return (
    <Layout title={t.twoFactor.title}>
      <p>{t.twoFactor.intro}</p>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          code.post('/two-factor-challenge')
        }}
      >
        <Field
          label={t.twoFactor.code}
          name="code"
          autoComplete="one-time-code"
          inputMode="numeric"
          value={code.data.code}
          onChange={(event) => code.setData('code', event.target.value)}
          error={code.errors.code}
        />
        <button type="submit" disabled={code.processing}>
          {t.twoFactor.submit}
        </button>
      </form>
      <section>
        <p className="muted">{t.twoFactor.lost}</p>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            recovery.post('/two-factor-challenge')
          }}
        >
          <Field
            label={t.twoFactor.recovery}
            name="recovery_code"
            autoComplete="off"
            value={recovery.data.recovery_code}
            onChange={(event) => recovery.setData('recovery_code', event.target.value)}
            error={recovery.errors.recovery_code}
          />
          <button type="submit" disabled={recovery.processing}>
            {t.twoFactor.submit}
          </button>
        </form>
      </section>
    </Layout>
  )
}

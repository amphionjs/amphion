import { router, useForm } from '@inertiajs/react'
import type { InferPageProps } from '@amphion/inertia'
import { type FormEvent, useState } from 'react'
import type SecurityController from '#app/Http/Controllers/SecurityController.ts'
import Field from '../components/Field.tsx'
import Layout from '../components/Layout.tsx'
import { addPasskey } from '../passkeys.ts'
import { useShared } from '../types.ts'

type Props = InferPageProps<typeof SecurityController, 'show'>

export default function Security({ twoFactor, recoveryCodes, passkeys }: Props) {
  const { t } = useShared()
  const confirm = useForm({ code: '' })
  const [name, setName] = useState(t.security.defaultName)
  const [passkeyError, setPasskeyError] = useState('')

  const add = async () => {
    try {
      await addPasskey(name)
      router.reload()
    } catch (error) {
      setPasskeyError((error as Error).message)
    }
  }

  const codes =
    recoveryCodes.length > 0 ? (
      <>
        <p>{t.security.storeCodes}</p>
        <pre className="codes">{recoveryCodes.join('\n')}</pre>
      </>
    ) : null

  return (
    <Layout title={t.security.title} size="wide">
      <section className="card">
        <h2>{t.security.twoFactor}</h2>
        {twoFactor.enabled ? (
          <>
            <p>{twoFactor.status}</p>
            {codes}
            <div className="actions">
              <button
                type="button"
                className="secondary"
                onClick={() => router.post('/user/two-factor/recovery-codes')}
              >
                {t.security.newCodes}
              </button>
              <button type="button" className="danger" onClick={() => router.delete('/user/two-factor')}>
                {t.security.turnOff}
              </button>
            </div>
          </>
        ) : twoFactor.otpauthUrl ? (
          <>
            <p>{t.security.pending}</p>
            <pre className="codes">{twoFactor.otpauthUrl}</pre>
            {codes}
            <form
              onSubmit={(event: FormEvent) => {
                event.preventDefault()
                confirm.post('/user/two-factor/confirm')
              }}
            >
              <Field
                label={t.security.code}
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                value={confirm.data.code}
                onChange={(event) => confirm.setData('code', event.target.value)}
                error={confirm.errors.code}
              />
              <button type="submit">{t.security.confirm}</button>
            </form>
          </>
        ) : (
          <>
            <p>{t.security.off}</p>
            <button type="button" onClick={() => router.post('/user/two-factor')}>
              {t.security.turnOn}
            </button>
          </>
        )}
      </section>
      <section className="card">
        <h2>{t.security.passkeys}</h2>
        {passkeys.length === 0 ? (
          <p className="muted">{t.security.noPasskeys}</p>
        ) : (
          <ul className="list">
            {passkeys.map((passkey) => (
              <li key={passkey.id}>
                <span>
                  {passkey.name}
                  <span className="meta muted">
                    {t.security.added} {passkey.createdAt}
                    {passkey.lastUsedAt ? `, ${t.security.lastUsed} ${passkey.lastUsedAt}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className="danger small"
                  onClick={() => router.delete(`/user/passkeys/${passkey.id}`)}
                >
                  {t.security.remove}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Field
          label={t.security.name}
          name="passkey_name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="button" onClick={add}>
          {t.security.add}
        </button>
        {passkeyError ? <span className="error">{passkeyError}</span> : null}
      </section>
    </Layout>
  )
}

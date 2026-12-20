// Passkeys: adding one (the security page) and logging in with one (the login page). The JSON
// requests carry the CSRF token from the XSRF-TOKEN cookie, as Inertia's own requests do.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'

function xsrfToken(): string {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='))
  return cookie === undefined ? '' : decodeURIComponent(cookie.slice('XSRF-TOKEN='.length))
}

async function post<T>(url: string, body: unknown = {}): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-xsrf-token': xsrfToken(),
    },
    body: JSON.stringify(body),
  })
  const data = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) throw new Error(data.message ?? 'The passkey request failed.')
  return data as T
}

/** Creates a passkey on this device and saves it. */
export async function addPasskey(name: string): Promise<void> {
  const options =
    await post<Parameters<typeof startRegistration>[0]['optionsJSON']>('/user/passkeys/options')
  const response = await startRegistration({ optionsJSON: options })
  await post('/user/passkeys', { name, response })
}

/** Logs in with a passkey; returns where to go next. */
export async function loginWithPasskey(): Promise<string> {
  const options =
    await post<Parameters<typeof startAuthentication>[0]['optionsJSON']>('/passkeys/login/options')
  const response = await startAuthentication({ optionsJSON: options })
  const { redirect } = await post<{ redirect: string }>('/passkeys/login', { response })
  return redirect
}

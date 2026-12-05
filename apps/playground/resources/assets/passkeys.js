// Passkey buttons: adding one (the security page) and logging in with one (the login page).
// Served as a file next to @simplewebauthn/browser, so no inline script is needed.
const token = document.querySelector('meta[name="csrf-token"]')?.content ?? ''
const { startRegistration, startAuthentication } = globalThis.SimpleWebAuthnBrowser

async function post(url, body = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-csrf-token': token,
    },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.message ?? 'The passkey request failed.')
  return data
}

function report(error) {
  const target = document.querySelector('[data-passkey-error]')
  if (target) target.textContent = error.message
}

document.querySelector('[data-passkey-register]')?.addEventListener('click', async () => {
  try {
    const name = document.querySelector('[name=passkey_name]')?.value || 'Passkey'
    const options = await post('/user/passkeys/options')
    const response = await startRegistration({ optionsJSON: options })
    await post('/user/passkeys', { name, response })
    location.reload()
  } catch (error) {
    report(error)
  }
})

document.querySelector('[data-passkey-login]')?.addEventListener('click', async () => {
  try {
    const options = await post('/passkeys/login/options')
    const response = await startAuthentication({ optionsJSON: options })
    const { redirect } = await post('/passkeys/login', { response })
    location.href = redirect
  } catch (error) {
    report(error)
  }
})

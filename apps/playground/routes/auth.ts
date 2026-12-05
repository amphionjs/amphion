// The auth pages, like Laravel Breeze's routes/auth.php. Loaded by routes/web.ts, so they run in
// the `web` group (sessions and CSRF protection).
import { Route } from '@amphion/http'
import AuthenticatedSessionController from '#app/Http/Controllers/Auth/AuthenticatedSessionController.ts'
import ConfirmablePasswordController from '#app/Http/Controllers/Auth/ConfirmablePasswordController.ts'
import EmailVerificationController from '#app/Http/Controllers/Auth/EmailVerificationController.ts'
import GitHubLoginController from '#app/Http/Controllers/Auth/GitHubLoginController.ts'
import NewPasswordController from '#app/Http/Controllers/Auth/NewPasswordController.ts'
import PasskeyLoginController from '#app/Http/Controllers/Auth/PasskeyLoginController.ts'
import PasswordResetLinkController from '#app/Http/Controllers/Auth/PasswordResetLinkController.ts'
import RegisteredUserController from '#app/Http/Controllers/Auth/RegisteredUserController.ts'
import TwoFactorChallengeController from '#app/Http/Controllers/Auth/TwoFactorChallengeController.ts'
import SecurityController from '#app/Http/Controllers/SecurityController.ts'

Route.group({ middleware: 'guest' }, () => {
  Route.get('/register', [RegisteredUserController, 'create']).name('register')
  Route.post('/register', [RegisteredUserController, 'store']).middleware('throttle:6,1')

  Route.get('/login', [AuthenticatedSessionController, 'create']).name('login')
  Route.post('/login', [AuthenticatedSessionController, 'store']).middleware('throttle:login')

  Route.get('/forgot-password', [PasswordResetLinkController, 'create']).name('password.request')
  Route.post('/forgot-password', [PasswordResetLinkController, 'store'])
    .name('password.email')
    .middleware('throttle:6,1')
  Route.get('/reset-password/{token}', [NewPasswordController, 'create']).name('password.reset')
  Route.post('/reset-password', [NewPasswordController, 'store']).name('password.store')

  Route.get('/two-factor-challenge', [TwoFactorChallengeController, 'create']).name(
    'two-factor.login',
  )
  Route.post('/two-factor-challenge', [TwoFactorChallengeController, 'store']).middleware(
    'throttle:two-factor',
  )

  Route.post('/passkeys/login/options', [PasskeyLoginController, 'options']).middleware(
    'throttle:login',
  )
  Route.post('/passkeys/login', [PasskeyLoginController, 'store']).middleware('throttle:login')

  Route.get('/auth/github/redirect', [GitHubLoginController, 'redirect']).name('github.redirect')
  Route.get('/auth/github/callback', [GitHubLoginController, 'callback']).name('github.callback')
})

Route.group({ middleware: 'auth' }, () => {
  Route.post('/logout', [AuthenticatedSessionController, 'destroy']).name('logout')

  Route.get('/email/verify', [EmailVerificationController, 'notice']).name('verification.notice')
  Route.get('/email/verify/{id}/{hash}', [EmailVerificationController, 'verify'])
    .name('verification.verify')
    .middleware(['signed', 'throttle:6,1'])
  Route.post('/email/verification-notification', [EmailVerificationController, 'send'])
    .name('verification.send')
    .middleware('throttle:6,1')

  Route.get('/confirm-password', [ConfirmablePasswordController, 'show']).name('password.confirm')
  Route.post('/confirm-password', [ConfirmablePasswordController, 'store'])

  // Changing how the user logs in: a verified email and a password confirmed in the last 3 hours.
  Route.group({ middleware: ['verified', 'password.confirm'] }, () => {
    Route.get('/user/security', [SecurityController, 'show']).name('security')
    Route.post('/user/two-factor', [SecurityController, 'enableTwoFactor'])
    Route.post('/user/two-factor/confirm', [SecurityController, 'confirmTwoFactor'])
    Route.delete('/user/two-factor', [SecurityController, 'disableTwoFactor'])
    Route.post('/user/two-factor/recovery-codes', [SecurityController, 'regenerateRecoveryCodes'])
    Route.post('/user/passkeys/options', [SecurityController, 'passkeyOptions'])
    Route.post('/user/passkeys', [SecurityController, 'storePasskey'])
    Route.delete('/user/passkeys/{passkey}', [SecurityController, 'destroyPasskey']).whereNumber(
      'passkey',
    )
  })
})

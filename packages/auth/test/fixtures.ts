import { DatabaseServiceProvider, Schema } from '@amphion/database'
import { EncryptionServiceProvider, generateKey } from '@amphion/encryption'
import { HashServiceProvider } from '@amphion/hash'
import type { Router } from '@amphion/http'
import { csrfToken, SessionServiceProvider } from '@amphion/session'
import { serve, type TestServer } from '../../http/test/helpers.ts'
import { Browser } from '../../session/test/browser.ts'
import {
  type AuthConfig,
  AuthServiceProvider,
  completeTwoFactorChallenge,
  type JwtGuard,
  loginWithPasskey,
  Password,
  passkeyAuthenticationOptions,
  passkeyRegistrationOptions,
  registerPasskey,
  startTwoFactorChallenge,
  verifyEmail,
} from '../src/index.ts'
import { Admin, User } from './models.ts'

export { Admin, User }

/** The users, admins, personal_access_tokens and sessions tables. */
export async function createAuthSchema(): Promise<void> {
  for (const table of ['users', 'admins']) {
    await Schema.dropIfExists(table)
    await Schema.create(table, (t) => {
      t.id()
      t.string('name')
      t.string('email').unique()
      t.string('password')
      t.string('remember_token', 100).nullable()
      t.timestamp('email_verified_at').nullable()
      t.text('two_factor_secret').nullable()
      t.text('two_factor_recovery_codes').nullable()
      t.timestamp('two_factor_confirmed_at').nullable()
      t.timestamps()
    })
  }
  await Schema.dropIfExists('password_reset_tokens')
  await Schema.create('password_reset_tokens', (t) => {
    t.string('email').primary()
    t.string('token')
    t.timestamp('created_at').nullable()
  })
  await Schema.dropIfExists('passkeys')
  await Schema.create('passkeys', (t) => {
    t.id()
    t.morphs('owner')
    t.string('name')
    t.string('credential_id').unique()
    t.text('public_key')
    t.bigInteger('counter').default(0)
    t.text('transports').nullable()
    t.boolean('backed_up').default(false)
    t.timestamp('last_used_at').nullable()
    t.timestamps()
  })
  await Schema.dropIfExists('personal_access_tokens')
  await Schema.create('personal_access_tokens', (t) => {
    t.id()
    t.morphs('tokenable')
    t.text('name')
    t.string('token', 64).unique()
    t.text('abilities').nullable()
    t.timestamp('last_used_at').nullable()
    t.timestamp('expires_at').nullable().index()
    t.timestamps()
  })
  await Schema.dropIfExists('sessions')
  await Schema.create('sessions', (t) => {
    t.string('id').primary()
    t.foreignId('user_id').nullable().index()
    t.string('ip_address', 45).nullable()
    t.text('user_agent').nullable()
    t.longText('payload')
    t.integer('last_activity').index()
  })
}

export const JWT_SECRET = 'a-test-secret-that-is-at-least-32-bytes-long'

export function authConfig(extra: Partial<AuthConfig> = {}): AuthConfig {
  return {
    defaults: { guard: 'web' },
    guards: {
      web: { driver: 'session', provider: 'users' },
      api: { driver: 'token', provider: 'users' },
      jwt: { driver: 'jwt', provider: 'users', secret: JWT_SECRET, ttl: '1h' },
      admin: { driver: 'token', provider: 'admins' },
    },
    providers: {
      users: { driver: 'orm', model: User },
      admins: { driver: 'orm', model: () => Promise.resolve({ default: Admin }) },
    },
    ...extra,
  }
}

function routes(router: Router): void {
  router.get('/token', () => ({ token: csrfToken() }))
  router
    .get('/login', () => 'login form')
    .name('login')
    .middleware('guest')
  router.post('/login', async ({ auth, request, response }) => {
    const ok = await auth.attempt(
      { email: request.input('email'), password: request.input('password') },
      request.boolean('remember'),
    )
    if (!ok) return response.status(422).json({ ok: false })
    return response.redirect().intended('/home')
  })
  router.get('/me', async ({ auth }) => {
    const user = await auth.user()
    return { id: user?.getAuthIdentifier() ?? null, viaRemember: auth.viaRemember() }
  })
  router.get('/dashboard', () => 'dashboard').middleware('auth')
  router.post('/logout', async ({ auth }) => {
    await auth.logout()
    return { ok: true }
  })
  router.post('/logout-others', async ({ auth, request }) => ({
    ok: await auth.logoutOtherDevices(String(request.input('password'))),
  }))
  router.get('/drop-fingerprint', ({ session }) => {
    session.forget('password_hash_web')
    return 'dropped'
  })
  // Throttled before any auth middleware: still counted per logged-in user.
  router.get('/limited', () => 'ok').middleware('throttle:1,1')
  router.get('/links', async () => {
    const ada = await User.query().where('email', 'ada@example.com').firstOrFail()
    return { reset: ada.passwordResetUrl('token'), verify: ada.emailVerificationUrl() }
  })
  // Stores ?to= as the intended page, then reads it back the way a passkey login does.
  router.get('/intended', ({ request, response, session }) => {
    session.put('url.intended', String(request.query('to')))
    return { redirect: response.redirect().getIntendedUrl('/home') }
  })
  router.get('/can-everything', async ({ auth }) => {
    const user = (await auth.user()) as User
    return { can: user.tokenCan('anything') }
  })
}

/** The routes of the auth flows: password reset, verification, confirmation, 2FA, passkeys. */
function flowRoutes(router: Router): void {
  router.post('/forgot-password', async ({ request }) => ({
    status: await Password.sendResetLink({ email: request.input('email') }),
  }))
  router.get('/reset-password/{token}', () => 'reset form').name('password.reset')
  router.post('/reset-password', async ({ request }) => ({
    status: await Password.reset(
      {
        email: request.input('email'),
        token: request.input('token'),
        password: request.input('password'),
      },
      async (user, password) => {
        ;(user as User).password = password
        await (user as User).save()
      },
    ),
  }))
  router.get('/email/verify', () => 'verify notice').name('verification.notice')
  router
    .get('/email/verify/{id}/{hash}', async (ctx) => {
      await verifyEmail(ctx)
      return 'verified'
    })
    .name('verification.verify')
    .middleware(['auth', 'signed'])
  router.post('/email/verification-notification', async ({ auth }) => {
    await ((await auth.user()) as User).sendEmailVerificationNotification()
    return 'sent'
  })
  router.get('/verified-only', () => 'members').middleware(['auth', 'verified'])
  router.get('/confirm-password', () => 'confirm form').name('password.confirm')
  router.post('/confirm-password', async ({ auth, request, response, session }) => {
    const user = (await auth.user()) as User
    if (!(await auth.validate({ email: user.email, password: request.input('password') }))) {
      return response.status(422).json({ ok: false })
    }
    session.passwordConfirmed()
    return response.redirect().intended('/')
  })
  router.get('/sensitive', () => 'sensitive').middleware(['auth', 'password.confirm'])
  // Two-factor.
  router.post('/two-factor/enable', async ({ auth }) => {
    const user = (await auth.user()) as User
    const codes = await user.enableTwoFactorAuthentication()
    return { codes, url: user.twoFactorOtpauthUrl() }
  })
  router.post('/two-factor/confirm', async ({ auth, request }) => ({
    ok: await ((await auth.user()) as User).confirmTwoFactorAuthentication(
      String(request.input('code')),
    ),
  }))
  router.post('/login-2fa', async (ctx) => {
    const { auth, request } = ctx
    let challenged = false
    const ok = await auth.attemptWhen(
      { email: request.input('email'), password: request.input('password') },
      (user) => {
        if ((user as User).hasEnabledTwoFactorAuthentication()) {
          startTwoFactorChallenge(ctx, user, request.boolean('remember'))
          challenged = true
          return false
        }
        return true
      },
    )
    return { ok, challenged }
  })
  router.post('/two-factor-challenge', async (ctx) => ({
    ok: await completeTwoFactorChallenge(ctx, {
      code: ctx.request.input('code') as string | null,
      recoveryCode: ctx.request.input('recovery_code') as string | null,
    }),
  }))
  // Passkeys.
  router.post('/passkeys/options', async (ctx) =>
    passkeyRegistrationOptions(ctx, (await ctx.auth.user()) as User),
  )
  router.post('/passkeys', async (ctx) => {
    const passkey = await registerPasskey(
      ctx,
      (await ctx.auth.user()) as User,
      ctx.request.input('response') as never,
      String(ctx.request.input('name', 'Passkey')),
    )
    return { id: passkey.id }
  })
  router.post('/passkeys/login/options', (ctx) => passkeyAuthenticationOptions(ctx))
  router.post('/passkeys/login', async (ctx) => {
    const user = await loginWithPasskey(ctx, ctx.request.input('response') as never)
    return { id: user.getAuthIdentifier() }
  })
}

function apiRoutes(router: Router): void {
  router.post('/tokens', async ({ auth, request, response }) => {
    const credentials = { email: request.input('email'), password: request.input('password') }
    if (!(await auth.guard('web').validate(credentials))) return response.status(401).json({})
    const user = await User.query().where('email', credentials.email).firstOrFail()
    const abilities = request.input('abilities', ['*']) as string[]
    return { token: (await user.createToken('test', abilities)).plainTextToken }
  })
  router
    .get('/me', async ({ auth }) => ({ id: (await auth.user())?.getAuthIdentifier() }))
    .middleware('auth:api')
  router.get('/posts', () => 'read').middleware(['auth:api', 'abilities:posts:read'])
  router
    .post('/posts', () => 'written')
    .middleware(['auth:api', 'abilities:posts:read,posts:write'])
  router.get('/either', () => 'ok').middleware(['auth:api', 'ability:posts:write,admin'])
  router.get('/admin', () => 'admin').middleware('auth:admin')
  router
    .get('/custom', async ({ auth }) => ({ id: (await auth.user())?.getAuthIdentifier() }))
    .middleware('auth:custom')
  router.post('/jwt', async ({ auth, request, response }) => {
    const token = await auth.guard<JwtGuard>('jwt').attempt({
      email: request.input('email'),
      password: request.input('password'),
    })
    return token === false ? response.status(401).json({}) : { token }
  })
  router
    .get('/jwt/me', async ({ auth }) => ({ id: (await auth.user())?.getAuthIdentifier() }))
    .middleware('auth:jwt')
}

/** An app with sessions, auth and an in-memory SQLite database, plus a browser. */
export interface AuthApp {
  server: TestServer
  ada: User
  browser: Browser
}

export async function authApp(
  options: {
    auth?: AuthConfig
    session?: Record<string, unknown>
    app?: Record<string, unknown>
  } = {},
): Promise<AuthApp> {
  const server = await serve({
    providers: [
      EncryptionServiceProvider,
      HashServiceProvider,
      DatabaseServiceProvider,
      SessionServiceProvider,
      AuthServiceProvider,
    ],
    config: {
      // Debug on: reset and verification links are written to stderr, where the tests read them.
      app: { key: generateKey(), debug: true, ...options.app },
      hashing: { argon: { memory: 1024, time: 1, threads: 1 }, bcrypt: { rounds: 4 } },
      database: {
        default: 'sqlite',
        connections: { sqlite: { driver: 'sqlite', database: ':memory:' } },
      },
      session: options.session ?? { driver: 'memory' },
      auth: options.auth ?? authConfig(),
    },
    routes: (router) => {
      routes(router)
      flowRoutes(router)
    },
    api: apiRoutes,
  })
  await createAuthSchema()
  const ada = await User.create({
    name: 'Ada',
    email: 'ada@example.com',
    password: 'secret-password',
  })
  return { server, ada, browser: new Browser(server) }
}

/** Logs a browser in through the form. */
export async function login(
  browser: Browser,
  password = 'secret-password',
  remember = false,
): Promise<globalThis.Response> {
  return browser.post('/login', {
    _token: await browser.token(),
    email: 'ada@example.com',
    password,
    ...(remember ? { remember: '1' } : {}),
  })
}

import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose'

// A local OAuth 2.0 / OpenID Connect provider for the tests: discovery, an authorize endpoint
// that approves at once, a token endpoint that checks PKCE, signed ID tokens, userinfo, and a
// GitHub-like API. No network access.

interface Grant {
  challenge: string
  redirectUri: string
  nonce: string | undefined
  used: boolean
}

export interface FakeProvider {
  url: string
  clientId: string
  clientSecret: string
  /** Changes the nonce put in the next ID tokens (to test that it is checked). */
  forgeNonce: string | undefined
  close(): Promise<void>
}

function body(request: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve) => {
    let data = ''
    request.on('data', (chunk: Buffer) => {
      data += chunk.toString()
    })
    request.on('end', () => resolve(new URLSearchParams(data)))
  })
}

export async function startFakeProvider(): Promise<FakeProvider> {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' }
  const grants = new Map<string, Grant>()
  const state: FakeProvider = {
    url: '',
    clientId: 'test-client',
    clientSecret: 'test-secret',
    forgeNonce: undefined,
    close: async () => {},
  }
  const json = (response: import('node:http').ServerResponse, status: number, value: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(value))
  }

  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', state.url)
    switch (url.pathname) {
      case '/.well-known/openid-configuration':
        return json(response, 200, {
          issuer: state.url,
          authorization_endpoint: `${state.url}/authorize`,
          token_endpoint: `${state.url}/token`,
          userinfo_endpoint: `${state.url}/userinfo`,
          jwks_uri: `${state.url}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
        })
      case '/jwks':
        return json(response, 200, { keys: [jwk] })
      case '/authorize': {
        const code = randomBytes(16).toString('hex')
        grants.set(code, {
          challenge: url.searchParams.get('code_challenge') ?? '',
          redirectUri: url.searchParams.get('redirect_uri') ?? '',
          nonce: url.searchParams.get('nonce') ?? undefined,
          used: false,
        })
        const back = new URL(url.searchParams.get('redirect_uri') ?? '')
        back.searchParams.set('code', code)
        back.searchParams.set('state', url.searchParams.get('state') ?? '')
        response.writeHead(302, { location: back.href })
        return response.end()
      }
      case '/token': {
        const form = await body(request)
        const grant = grants.get(form.get('code') ?? '')
        const verifier = form.get('code_verifier') ?? ''
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        if (
          grant === undefined ||
          grant.used ||
          form.get('client_secret') !== state.clientSecret ||
          grant.redirectUri !== form.get('redirect_uri') ||
          grant.challenge !== challenge
        ) {
          return json(response, 400, { error: 'invalid_grant' })
        }
        grant.used = true
        const now = Math.floor(Date.now() / 1000)
        const idToken = await new SignJWT({
          nonce: state.forgeNonce ?? grant.nonce,
          email: 'ada@example.com',
          email_verified: true,
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'test' })
          .setIssuer(state.url)
          .setAudience(state.clientId)
          .setSubject('oidc-user-1')
          .setIssuedAt(now)
          .setExpirationTime(now + 300)
          .sign(privateKey)
        return json(response, 200, {
          access_token: 'access-token-1',
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: 'refresh-token-1',
          scope: 'openid profile email',
          id_token: idToken,
        })
      }
      case '/userinfo':
        return json(response, 200, {
          sub: 'oidc-user-1',
          name: 'Ada Lovelace',
          preferred_username: 'ada',
          picture: 'https://example.com/ada.png',
        })
      case '/user':
        return json(response, 200, {
          id: 42,
          login: 'ada-gh',
          name: 'Ada GitHub',
          email: null,
          avatar_url: 'https://example.com/gh.png',
        })
      case '/user/emails':
        return json(response, 200, [
          { email: 'old@example.com', primary: false, verified: true },
          { email: 'ada@example.com', primary: true, verified: true },
        ])
      default:
        response.writeHead(404)
        return response.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  state.close = () => new Promise((resolve) => server.close(() => resolve()))
  return state
}

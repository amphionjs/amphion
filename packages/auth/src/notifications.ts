import { Application, type ConfigPath, Exception } from '@amphion/core'
import { InvalidAuthConfigException } from './errors.ts'

/** A link could not be sent: there is no mail yet, and printing it is allowed only in debug. */
export class LinkDeliveryException extends Exception {
  static override code: string | undefined = 'E_LINK_DELIVERY_NOT_CONFIGURED'
  static override help: string | undefined =
    'Override sendPasswordResetNotification() and sendEmailVerificationNotification() in your User model to send the link (mail arrives in Phase 7), or set APP_DEBUG=true in development to see links in the console.'
}

/**
 * The root of links that leave the app (reset and verification emails): `app.url`. Never the
 * request's host: a client chooses its `Host` header, and could have a victim's reset token
 * sent to its own domain. Without `app.url`, development uses the request's host; production
 * refuses.
 */
export function linkRoot(): string | undefined {
  const app = Application.getInstance()
  const url: unknown = app?.config.get('app.url' as ConfigPath)
  if (typeof url === 'string' && url !== '') return url
  if (app?.isProduction() ?? false) {
    throw new InvalidAuthConfigException('Links sent by email need app.url in production.', {
      help: "Set APP_URL to the app's public URL, such as https://example.com.",
    })
  }
  return undefined
}

/**
 * Delivers a link to a user, until `@amphion/mail` exists. With `app.debug` on, outside
 * production, it is written to stderr, so the link can be opened from the console during
 * development (like Laravel's `log` mailer). Anywhere else it refuses: a link carries a secret
 * token, which must not end up in logs.
 */
export function deliverLink(purpose: string, email: string, url: string): void {
  const app = Application.getInstance()
  const debug: unknown = app?.config.get('app.debug' as ConfigPath)
  if (debug !== true || (app?.isProduction() ?? false)) {
    throw new LinkDeliveryException(`There is no way to send the ${purpose} link yet.`)
  }
  console.error(`[auth] ${purpose} link for ${email}: ${url}`)
}

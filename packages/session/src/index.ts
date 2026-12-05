/**
 * @amphion/session: sessions with cookie, database and memory drivers, flash data, old input,
 * and CSRF protection, like Laravel's sessions.
 */

// Adds ctx.session, request.old(), response.with() / withErrors() / withInput(), and the
// redirect back after a failed validation.
export { type ErrorsInput, requireSession } from './augment.ts'
export { defineSessionConfig, type SessionConfig, type SessionDriverName } from './config.ts'
export {
  SessionNotStartedException,
  SessionTableMissingException,
  SessionTooLargeException,
  TokenMismatchException,
  UnknownSessionDriverException,
} from './errors.ts'
export { CookieSessionHandler } from './handlers/cookie.ts'
export { DatabaseSessionHandler } from './handlers/database.ts'
export type { SessionData, SessionHandler } from './handlers/handler.ts'
export { MemorySessionHandler } from './handlers/memory.ts'
export { csrfField, csrfToken, session } from './helpers.ts'
export {
  type ResolvedSessionConfig,
  resolveSessionConfig,
  type SessionHandlerFactory,
  SessionManager,
} from './manager.ts'
export { MessageBag } from './message-bag.ts'
export { StartSession } from './middleware/start-session.ts'
export {
  type CsrfOptions,
  ValidateCsrfToken,
  XSRF_COOKIE,
} from './middleware/validate-csrf-token.ts'
export { SessionServiceProvider } from './provider.ts'
export { sessionOf } from './request-session.ts'
export { generateSessionId, isValidSessionId, Session } from './session.ts'

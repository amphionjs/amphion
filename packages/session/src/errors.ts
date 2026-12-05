import { Exception } from '@amphion/core'
import { HttpException } from '@amphion/http'

// The errors @amphion/session throws. Messages never contain a session id or a token.

/**
 * The CSRF token is missing or wrong, or the request came from another site (419), like
 * Laravel's `TokenMismatchException`. Usually the form's page was open longer than the session.
 */
export class TokenMismatchException extends HttpException {
  static override code: string | undefined = 'E_CSRF_TOKEN_MISMATCH'

  constructor(message = 'CSRF token mismatch.') {
    super(419, message)
  }
}

/** The session was used on a request that has none (a route outside the `web` group). */
export class SessionNotStartedException extends Exception {
  static override code: string | undefined = 'E_SESSION_NOT_STARTED'
  static override help: string | undefined =
    'Sessions run in the `web` middleware group. Define the route in routes/web.ts, or add the StartSession middleware to it.'
}

/** The `cookie` driver's data does not fit in a cookie (about 4 KB). */
export class SessionTooLargeException extends Exception {
  static override code: string | undefined = 'E_SESSION_TOO_LARGE'
  static override help: string | undefined =
    'Keep less in the session, or set `driver` in config/session.ts to `database`.'
}

/** The `database` driver's table does not exist yet. */
export class SessionTableMissingException extends Exception {
  static override code: string | undefined = 'E_SESSION_TABLE_MISSING'
  static override help: string | undefined =
    'Run node lyre.ts migrate (the migration comes with new apps; otherwise node lyre.ts make:session-table), or set SESSION_DRIVER=cookie.'
}

/** `config/session.ts` names a driver that does not exist. */
export class UnknownSessionDriverException extends Exception {
  static override code: string | undefined = 'E_UNKNOWN_SESSION_DRIVER'
  static override help: string | undefined =
    'Set `driver` in config/session.ts to cookie, database or memory, or register the driver with SessionManager.extend().'
}

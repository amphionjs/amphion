import { STATUS_CODES } from 'node:http'
import { Exception, type ExceptionOptions } from '@amphion/core'

/** Options for {@link HttpException}. */
export interface HttpExceptionOptions extends ExceptionOptions {
  /** Headers to send with the error response, such as `Allow` or `Retry-After`. */
  headers?: Record<string, string>
}

/**
 * An error that maps to an HTTP status, like Symfony's `HttpException` in Laravel. Its message is
 * shown to the client, so never put internal details in it.
 */
export class HttpException extends Exception {
  /** Headers to send with the error response. */
  headers: Record<string, string>

  constructor(status: number, message?: string, options: HttpExceptionOptions = {}) {
    super(message ?? STATUS_CODES[status] ?? 'Error', { ...options, status })
    this.headers = options.headers ?? {}
  }
}

/** No route matches the request (404). */
export class NotFoundHttpException extends HttpException {
  static override code: string | undefined = 'E_ROUTE_NOT_FOUND'

  constructor(message = 'Not Found', options: HttpExceptionOptions = {}) {
    super(404, message, options)
  }
}

/** A route matches the path but not the method (405). Sends the `Allow` header. */
export class MethodNotAllowedHttpException extends HttpException {
  static override code: string | undefined = 'E_METHOD_NOT_ALLOWED'

  constructor(allowed: readonly string[], message = 'Method Not Allowed') {
    super(405, message, { headers: { allow: allowed.join(', ') } })
  }
}

/**
 * The request body or an upload is larger than the configured limit (413). With `close`, the
 * connection is closed after the response, because the rest of the body was not read.
 */
export class PayloadTooLargeException extends HttpException {
  static override code: string | undefined = 'E_REQUEST_TOO_LARGE'

  constructor(message = 'Payload Too Large', options: { close?: boolean } = {}) {
    super(413, message, options.close === false ? {} : { headers: { connection: 'close' } })
  }
}

/**
 * Too many requests (429), like Laravel's `ThrottleRequestsException`. Sends `Retry-After` and
 * the `X-RateLimit-*` headers.
 */
export class ThrottleRequestsException extends HttpException {
  static override code: string | undefined = 'E_TOO_MANY_REQUESTS'

  constructor(message = 'Too Many Attempts.', options: HttpExceptionOptions = {}) {
    super(429, message, options)
  }
}

/** The request body could not be parsed (400). */
export class InvalidBodyException extends HttpException {
  static override code: string | undefined = 'E_INVALID_BODY'

  constructor(message = 'The request body is invalid.', code?: string) {
    super(400, message, code === undefined ? {} : { code })
  }
}

/** The request body uses an encoding or charset the server does not accept (415). */
export class UnsupportedMediaTypeException extends HttpException {
  static override code: string | undefined = 'E_UNSUPPORTED_MEDIA_TYPE'

  constructor(message = 'Unsupported Media Type') {
    super(415, message)
  }
}

/**
 * Stops the request with an HTTP error, like Laravel's `abort()`:
 *
 * ```ts
 * abort(404)
 * abort(403, 'You cannot edit this post.')
 * ```
 */
export function abort(status: number, message?: string, headers?: Record<string, string>): never {
  if (status === 404) throw new NotFoundHttpException(message, { headers })
  throw new HttpException(status, message, { headers })
}

/** Calls {@link abort} when `condition` is true. */
export function abortIf(
  condition: unknown,
  status: number,
  message?: string,
  headers?: Record<string, string>,
): void {
  if (condition) abort(status, message, headers)
}

/** Calls {@link abort} unless `condition` is true. */
export function abortUnless(
  condition: unknown,
  status: number,
  message?: string,
  headers?: Record<string, string>,
): void {
  if (!condition) abort(status, message, headers)
}

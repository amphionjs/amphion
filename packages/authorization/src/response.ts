import { STATUS_CODES } from 'node:http'
import { NotFoundHttpException } from '@amphion/http'
import { AuthorizationException } from '@amphion/validator'

/**
 * The answer of a gate or policy, with an optional message, like Laravel's
 * `Illuminate\Auth\Access\Response`:
 *
 * ```ts
 * Gate.define('edit-settings', (user) =>
 *   user.is_admin ? AuthResponse.allow() : AuthResponse.deny('You must be an administrator.'),
 * )
 * ```
 */
export class AuthResponse {
  readonly #allowed: boolean
  /** Why it was denied (or a note when allowed). */
  readonly message: string | undefined
  /** A code for the client, such as `E_NOT_OWNER`. */
  readonly code: string | undefined
  /** The HTTP status of a denial: 403 unless set. */
  readonly status: number | undefined

  constructor(allowed: boolean, message?: string, code?: string, status?: number) {
    this.#allowed = allowed
    this.message = message
    this.code = code
    this.status = status
  }

  /** Allowed. */
  static allow(message?: string, code?: string): AuthResponse {
    return new AuthResponse(true, message, code)
  }

  /** Denied (403). */
  static deny(message?: string, code?: string): AuthResponse {
    return new AuthResponse(false, message, code)
  }

  /** Denied with another status. */
  static denyWithStatus(status: number, message?: string, code?: string): AuthResponse {
    return new AuthResponse(false, message, code, status)
  }

  /** Denied as a 404, so the client cannot tell that the resource exists. */
  static denyAsNotFound(message?: string, code?: string): AuthResponse {
    return new AuthResponse(false, message, code, 404)
  }

  allowed(): boolean {
    return this.#allowed
  }

  denied(): boolean {
    return !this.#allowed
  }

  /**
   * Returns the response when allowed; throws when denied: `E_UNAUTHORIZED_ACTION` (403, or
   * the status set), or a plain 404 for `denyAsNotFound()`.
   */
  authorize(): this {
    if (this.#allowed) return this
    if (this.status === 404) throw new NotFoundHttpException(this.message ?? 'Not Found')
    const message =
      this.message ??
      (this.status === undefined ? undefined : STATUS_CODES[this.status]) ??
      'This action is unauthorized.'
    throw new AuthorizationException(message, {
      ...(this.status === undefined ? {} : { status: this.status }),
      ...(this.code === undefined ? {} : { code: this.code }),
    })
  }

  toJSON(): { allowed: boolean; message: string | undefined; code: string | undefined } {
    return { allowed: this.#allowed, message: this.message, code: this.code }
  }
}

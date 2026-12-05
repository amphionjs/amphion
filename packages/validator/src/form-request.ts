import { Exception, type ExceptionOptions } from '@amphion/core'
import { HttpContext, type Request, type RouteParams, UrlGenerator } from '@amphion/http'
import { type Validated, type ValidationSchema, validate } from './validate.ts'
import { ValidationException } from './validation-exception.ts'

/**
 * The action is not allowed (403), like Laravel's `AuthorizationException`: a Form Request's
 * `authorize()` returned false, or a gate or policy denied it (`@amphion/authorization`, which
 * may set another status or code).
 */
export class AuthorizationException extends Exception {
  static override status = 403
  static override code: string | undefined = 'E_UNAUTHORIZED_ACTION'

  constructor(message = 'This action is unauthorized.', options: ExceptionOptions = {}) {
    super(message, options)
  }
}

interface OptionalHooks {
  authorize?(): boolean | Promise<boolean>
  messages?(): Record<string, string>
  attributes?(): Record<string, string>
  redirect?: string
  redirectRoute?: string
  errorBag?: string
}

/**
 * A request with its own validation rules and authorization, like Laravel's Form Requests:
 *
 * ```ts
 * export default class StorePostRequest extends FormRequest {
 *   authorize() {
 *     return this.request.header('x-role') === 'editor'
 *   }
 *
 *   rules() {
 *     return vine.object({
 *       title: vine.string().trim().minLength(3).maxLength(120),
 *       body: vine.string().minLength(10),
 *     })
 *   }
 * }
 * ```
 *
 * Inject it into a controller action (`static methods = { store: [StorePostRequest] }`, or
 * `request = resolve(StorePostRequest)`) and call `await request.validated()`: it runs
 * `authorize()` (403 `E_UNAUTHORIZED_ACTION` when false), then validates `data()` against
 * `rules()` (422 `E_VALIDATION_ERROR` with every message), and returns the typed output.
 *
 * Optional hooks, written without `override`: `authorize()`, `messages()` and `attributes()`
 * (custom messages and field names, for VineJS rules). Optional fields, as in Laravel: `redirect`
 * (a path) or `redirectRoute` (a route name) where a browser goes after a failed validation
 * instead of back, and `errorBag` (the bag the errors are flashed under). `rules()` may return a VineJS schema, a
 * compiled VineJS validator, or any Standard Schema validator (Zod, Valibot).
 */
export abstract class FormRequest {
  static inject: readonly [typeof HttpContext] = [HttpContext] as const

  /** The current request's context. */
  readonly ctx: HttpContext
  #validated: Promise<unknown> | undefined

  constructor(ctx: HttpContext) {
    this.ctx = ctx
  }

  /** The current request. */
  get request(): Request {
    return this.ctx.request
  }

  /** The route parameters. */
  get params(): RouteParams {
    return this.ctx.params
  }

  /** The validation rules. Called for each request, so they may depend on it. */
  abstract rules(): ValidationSchema

  /** The data to validate. Default: every input value and uploaded file. */
  data(): unknown {
    return this.ctx.request.all()
  }

  /** Authorizes and validates the request once, and returns the typed output. */
  validated(): Promise<Validated<ReturnType<this['rules']>>> {
    this.#validated ??= this.#run()
    return this.#validated as Promise<Validated<ReturnType<this['rules']>>>
  }

  async #run(): Promise<unknown> {
    const hooks = this as OptionalHooks
    if (hooks.authorize && !(await hooks.authorize())) throw new AuthorizationException()
    try {
      return await validate(this.rules(), this.data(), {
        messages: hooks.messages?.(),
        attributes: hooks.attributes?.(),
      })
    } catch (error) {
      if (error instanceof ValidationException) {
        if (hooks.errorBag !== undefined) error.errorBag = hooks.errorBag
        if (hooks.redirect !== undefined) error.redirectTo = hooks.redirect
        else if (hooks.redirectRoute !== undefined) {
          error.redirectTo = this.ctx.container
            .make(UrlGenerator)
            .route(hooks.redirectRoute as never, undefined, { absolute: false })
        }
      }
      throw error
    }
  }
}

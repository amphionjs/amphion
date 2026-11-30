import { Request } from '@amphion/http'
import {
  type Validated,
  type ValidationMessages,
  type ValidationSchema,
  validate,
} from './validate.ts'

declare module '@amphion/http' {
  interface Request {
    /**
     * Validates the request's input and files against a schema, like Laravel's
     * `$request->validate()`. Returns the typed output, or throws a 422 `ValidationException`.
     *
     * ```ts
     * const data = await request.validate(vine.object({ email: vine.string().email() }))
     * ```
     */
    validate<S extends ValidationSchema>(
      schema: S,
      options?: ValidationMessages,
    ): Promise<Validated<S>>
  }
}

if (!Object.hasOwn(Request.prototype, 'validate')) {
  Object.defineProperty(Request.prototype, 'validate', {
    configurable: true,
    writable: true,
    enumerable: false,
    value(this: Request, schema: ValidationSchema, options?: ValidationMessages) {
      return validate(schema, this.all(), options)
    },
  })
}

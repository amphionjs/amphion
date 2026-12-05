/**
 * @amphion/validator: Form Request classes and validation on VineJS, with Standard Schema
 * support (Zod, Valibot, ...).
 */

// Adds request.validate() to @amphion/http's Request.
import './request-macro.ts'

export { default as vine } from '@vinejs/vine'
export { AuthorizationException, FormRequest } from './form-request.ts'
export {
  type Validated,
  type ValidationMessages,
  type ValidationSchema,
  validate,
} from './validate.ts'
export { type BrowserRenderer, type ErrorBag, ValidationException } from './validation-exception.ts'

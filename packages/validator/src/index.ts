/**
 * @amphion/validator: Laravel's validation rules as typed fluent schemas, Form Requests and
 * error bags, with Standard Schema support (Zod, Valibot, ...) both ways.
 */

// Adds request.validate() to @amphion/http's Request.
import './request-macro.ts'

export { AuthorizationException, FormRequest } from './form-request.ts'
export {
  format as formatMessage,
  TRANSLATOR_KEY,
  VALIDATION_MESSAGES,
  type ValidationMessages,
  type ValidationTranslator,
} from './messages.ts'
export {
  type ExistsOptions,
  PRESENCE_VERIFIER_KEY,
  type PresenceQuery,
  type PresenceVerifier,
  PresenceVerifierMissingException,
  type UniqueOptions,
} from './presence.ts'
export { AnySchema } from './schema/any.ts'
export {
  type FieldMeta,
  type Infer,
  type RuleClosure,
  type RuleParams,
  Schema,
  type SchemaLike,
  type ValidationRule,
} from './schema/base.ts'
export {
  ArraySchema,
  type ObjectOutput,
  ObjectSchema,
  RecordSchema,
  type Shape,
  UnionSchema,
} from './schema/compound.ts'
export { DateSchema, type DateTarget, DateTimeSchema } from './schema/date.ts'
export { type DimensionRules, FileSchema } from './schema/file.ts'
export { BooleanSchema, EnumSchema, NumberSchema, StringSchema } from './schema/scalar.ts'
export { type SchemaBuilder, v } from './v.ts'
export { type Validated, type ValidationSchema, validate } from './validate.ts'
export { type BrowserRenderer, type ErrorBag, ValidationException } from './validation-exception.ts'

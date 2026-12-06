import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { ValidationMessages } from './messages.ts'
import { type Infer, runSchema, Schema, type SchemaLike } from './schema/base.ts'
import { type ErrorBag, ValidationException } from './validation-exception.ts'

/**
 * What validation accepts: an Amphion schema (`v.object({...})`) or any Standard Schema
 * validator such as Zod or Valibot.
 */
export type ValidationSchema = SchemaLike | StandardSchemaV1

/** The validated, typed output of a schema. */
export type Validated<S> = S extends SchemaLike
  ? Infer<S>
  : S extends StandardSchemaV1
    ? StandardSchemaV1.InferOutput<S>
    : never

/**
 * Validates data against a schema and returns the typed output, or throws a
 * {@link ValidationException} (422) with every message by field.
 *
 * ```ts
 * const data = await validate(v.object({ email: v.string().email() }), request.all())
 * ```
 *
 * `messages` and `attributes` replace the messages and field names of Amphion schemas.
 */
export async function validate<S extends ValidationSchema>(
  schema: S,
  data: unknown,
  options: ValidationMessages = {},
): Promise<Validated<S>> {
  if (schema instanceof Schema) {
    const result = await runSchema(schema, data, options)
    if (!result.ok) throw new ValidationException(result.errors)
    return result.value as Validated<S>
  }
  const standard = (schema as StandardSchemaV1)['~standard']
  if (typeof standard?.validate !== 'function') {
    throw new TypeError('The schema is neither an Amphion schema nor a Standard Schema validator.')
  }
  const result = await standard.validate(data)
  if (result.issues) throw new ValidationException(bagFromIssues(result.issues))
  return result.value as Validated<S>
}

/** Standard Schema issues as an error bag, with dot paths. */
function bagFromIssues(issues: readonly StandardSchemaV1.Issue[]): ErrorBag {
  const bag: ErrorBag = {}
  for (const issue of issues) {
    // The spec says a list of keys; some libraries give a dot path string.
    const path = issue.path as unknown as string | StandardSchemaV1.Issue['path']
    const field =
      typeof path === 'string'
        ? path
        : (path ?? [])
            .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
            .join('.')
    const key = field || '_'
    const list = bag[key]
    if (list) list.push(issue.message)
    else bag[key] = [issue.message]
  }
  return bag
}

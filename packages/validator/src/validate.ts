import type { StandardSchemaV1 } from '@standard-schema/spec'
import vine, { SimpleMessagesProvider, symbols, VineValidator } from '@vinejs/vine'
import type { Infer, SchemaTypes } from '@vinejs/vine/types'
import { type ErrorBag, ValidationException } from './validation-exception.ts'

/**
 * What validation accepts: a VineJS schema (`vine.object({...})`), a compiled VineJS validator
 * (`vine.compile(...)`, the fastest), or any Standard Schema validator such as Zod or Valibot.
 */
export type ValidationSchema = SchemaTypes | StandardSchemaV1

/** The validated, typed output of a schema. */
export type Validated<S> = S extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<S>
  : S extends SchemaTypes
    ? Infer<S>
    : never

/** Custom messages, for VineJS schemas. */
export interface ValidationMessages {
  /** By rule (`required`) or by field and rule (`email.required`). `{{ field }}` is replaced. */
  messages?: Record<string, string>
  /** Readable field names: `{ published_at: 'publish date' }`. */
  attributes?: Record<string, string>
}

/**
 * Validates data against a schema and returns the typed output, or throws a
 * {@link ValidationException} (422) with every message by field.
 *
 * ```ts
 * const data = await validate(vine.object({ email: vine.string().email() }), request.all())
 * ```
 */
export async function validate<S extends ValidationSchema>(
  schema: S,
  data: unknown,
  options: ValidationMessages = {},
): Promise<Validated<S>> {
  if (isVineSchema(schema)) {
    return (await validateWithVine(vine.compile(schema), data, options)) as Validated<S>
  }
  if (schema instanceof VineValidator) {
    return (await validateWithVine(
      schema as ReturnType<typeof vine.compile>,
      data,
      options,
    )) as Validated<S>
  }
  const standard = (schema as StandardSchemaV1)['~standard']
  if (typeof standard?.validate !== 'function') {
    throw new TypeError('The schema is neither a VineJS schema nor a Standard Schema validator.')
  }
  const result = await standard.validate(data)
  if (result.issues) throw new ValidationException(bagFromIssues(result.issues))
  return result.value as Validated<S>
}

function isVineSchema(schema: unknown): schema is SchemaTypes {
  return (
    schema !== null &&
    typeof schema === 'object' &&
    typeof (schema as Record<symbol, unknown>)[symbols.PARSE] === 'function'
  )
}

async function validateWithVine(
  validator: ReturnType<typeof vine.compile>,
  data: unknown,
  options: ValidationMessages,
): Promise<unknown> {
  const custom = options.messages !== undefined || options.attributes !== undefined
  const [error, value] = custom
    ? await validator.tryValidate(data, {
        messagesProvider: new SimpleMessagesProvider(
          options.messages ?? {},
          options.attributes ?? {},
        ),
      })
    : await validator.tryValidate(data)
  if (!error) return value
  const messages = (error as { messages?: { field: string; message: string }[] }).messages
  if (!Array.isArray(messages)) throw error
  const bag: ErrorBag = {}
  for (const { field, message } of messages) addMessage(bag, field, message)
  throw new ValidationException(bag)
}

/** Standard Schema issues as an error bag, with dot paths. */
function bagFromIssues(issues: readonly StandardSchemaV1.Issue[]): ErrorBag {
  const bag: ErrorBag = {}
  for (const issue of issues) {
    // The spec says a list of keys; some libraries (VineJS) give a dot path string.
    const path = issue.path as unknown as string | StandardSchemaV1.Issue['path']
    const field =
      typeof path === 'string'
        ? path
        : (path ?? [])
            .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
            .join('.')
    addMessage(bag, field || '_', issue.message)
  }
  return bag
}

function addMessage(bag: ErrorBag, field: string, message: string): void {
  const list = bag[field]
  if (list) list.push(message)
  else bag[field] = [message]
}

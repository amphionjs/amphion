import type { AnySchema } from './any.ts'
import type { ArraySchema, ObjectSchema, RecordSchema, UnionSchema } from './compound.ts'
import type { DateSchema, DateTimeSchema } from './date.ts'
import type { FileSchema } from './file.ts'
import type { BooleanSchema, EnumSchema, NumberSchema, StringSchema } from './scalar.ts'

/**
 * Every schema class by kind, with its output type `O` and whether its key is optional `P`.
 * Methods that change the output type (`nullable()`, `sometimes()`, `transform()`) return the
 * same kind of schema with new type arguments through it, so rules can follow in any order.
 */
export interface SchemaKinds<O, P extends boolean> {
  any: AnySchema<O, P>
  array: ArraySchema<O, P>
  boolean: BooleanSchema<O, P>
  date: DateSchema<O, P>
  datetime: DateTimeSchema<O, P>
  enum: EnumSchema<O, P>
  file: FileSchema<O, P>
  number: NumberSchema<O, P>
  object: ObjectSchema<O, P>
  record: RecordSchema<O, P>
  string: StringSchema<O, P>
  union: UnionSchema<O, P>
}

/** The same kind of schema as `S`, with output `O` and optional flag `P`. */
export type Rebrand<S, O, P extends boolean> = S extends {
  readonly '~kind': infer K extends keyof SchemaKinds<unknown, false>
}
  ? SchemaKinds<O, P>[K]
  : never

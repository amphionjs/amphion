import { AnySchema } from './schema/any.ts'
import type { Infer, SchemaLike } from './schema/base.ts'
import {
  type AnySchemaType,
  ArraySchema,
  type ObjectOutput,
  ObjectSchema,
  RecordSchema,
  type Shape,
  UnionSchema,
} from './schema/compound.ts'
import { DateSchema, DateTimeSchema } from './schema/date.ts'
import { FileSchema } from './schema/file.ts'
import { BooleanSchema, EnumSchema, NumberSchema, StringSchema } from './schema/scalar.ts'

/** The schema builder: `v.object({ email: v.string().email() })`. */
export interface SchemaBuilder {
  /** Any value; only the presence rules apply. */
  any(): AnySchema
  /** Text (Laravel's `string`). */
  string(): StringSchema
  /** A number; form text such as `'4.5'` is converted (Laravel's `numeric`). */
  number(): NumberSchema
  /** A whole number; form text such as `'42'` is converted (Laravel's `integer`). */
  integer(): NumberSchema
  /** `true` or `false`; `'1'`, `'on'`, `'yes'` and `'true'` count as true (Laravel's `boolean`). */
  boolean(): BooleanSchema
  /** A calendar date, as a `Temporal.PlainDate` (Laravel's `date`). */
  date(): DateSchema
  /** A point in time, as a `Temporal.Instant` (Laravel's `date`, with a time). */
  datetime(): DateTimeSchema
  /** An uploaded file (Laravel's `file`). */
  file(): FileSchema
  /** One of the values (Laravel's `Rule::enum` / `in`), typed as their union. */
  enum<const T extends readonly (string | number | boolean)[]>(values: T): EnumSchema<T[number]>
  /** One of an object's values: `v.enum(Status)` for `const Status = { Draft: 'draft' } as const`. */
  enum<const T extends Readonly<Record<string, string | number>>>(values: T): EnumSchema<T[keyof T]>
  /** Exactly this value. */
  literal<const T extends string | number | boolean>(value: T): EnumSchema<T>
  /** A list whose items match `item` (Laravel's `array` with `items.*` rules). */
  array<S extends AnySchemaType>(item: S): ArraySchema<Infer<S>[]>
  /** An object with these fields; other keys are left out of the output. */
  object<S extends Shape>(shape: S): ObjectSchema<ObjectOutput<S>>
  /** An object with any keys, whose values match `values`. */
  record<S extends AnySchemaType>(values: S): RecordSchema<Record<string, Infer<S>>>
  /** The first of the schemas that passes. */
  union<const S extends readonly AnySchemaType[]>(options: S): UnionSchema<Infer<S[number]>>
  /**
   * Adds a rule method to a schema class, like Laravel's `Validator::extend()`. Declare its
   * type with module augmentation:
   *
   * ```ts
   * declare module '@amphion/validator' {
   *   interface StringSchema<O, P> { phone(): this }
   * }
   * v.macro(StringSchema, 'phone', function () {
   *   return this.regex(/^\+?[0-9 ]{7,20}$/)
   * })
   * ```
   */
  macro<C extends abstract new (...args: never[]) => SchemaLike>(
    schemaClass: C,
    name: string,
    method: (this: InstanceType<C>, ...args: never[]) => InstanceType<C>,
  ): void
}

/** The schema builder. */
export const v: SchemaBuilder = {
  any: () => new AnySchema(),
  string: () => new StringSchema(),
  number: () => new NumberSchema(false),
  integer: () => new NumberSchema(true),
  boolean: () => new BooleanSchema(),
  date: () => new DateSchema(),
  datetime: () => new DateTimeSchema(),
  file: () => new FileSchema(),
  enum: (values: object) =>
    new EnumSchema(Array.isArray(values) ? values : Object.values(values)) as never,
  literal: (value) => new EnumSchema([value]) as never,
  array: (item) => new ArraySchema(item) as never,
  object: (shape) => new ObjectSchema(shape) as never,
  record: (values) => new RecordSchema(values) as never,
  union: (options) => new UnionSchema(options) as never,
  macro(schemaClass, name, method) {
    Object.defineProperty(schemaClass.prototype, name, {
      configurable: true,
      writable: true,
      enumerable: false,
      value: method,
    })
  },
}

import {
  type FieldMeta,
  INVALID,
  type Infer,
  type IsOptional,
  MISSING,
  type Run,
  Schema,
  type SchemaLike,
} from './base.ts'

/** Any schema, as the building blocks of objects, lists and unions take them. */
export type AnySchemaType = SchemaLike

/** The fields of an object schema. */
export type Shape = Readonly<Record<string, AnySchemaType>>

type Simplify<T> = { [K in keyof T]: T[K] } & {}

/** The output of an object schema: optional keys for `sometimes()` fields. */
export type ObjectOutput<S extends Shape> = Simplify<
  {
    -readonly [K in keyof S as IsOptional<S[K]> extends true ? never : K]: Infer<S[K]>
  } & {
    -readonly [K in keyof S as IsOptional<S[K]> extends true ? K : never]?: Infer<S[K]>
  }
>

function child(meta: FieldMeta, key: string, parent: unknown): FieldMeta {
  return {
    path: meta.path === '' ? key : `${meta.path}.${key}`,
    name: key,
    data: meta.data,
    parent,
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * A list (`v.array(v.string())`, Laravel's `array` with `items.*` rules). Sizes count items.
 */
export class ArraySchema<O = unknown[], P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'array'
  protected readonly typeRule: string = 'array'
  /** The schema of each item. */
  readonly item: AnySchemaType

  constructor(item: AnySchemaType) {
    super()
    this.item = item
  }

  protected override get sizeKind(): string {
    return 'array'
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return Array.isArray(value) ? value : INVALID
  }

  protected override children(value: unknown, meta: FieldMeta, run: Run): unknown {
    const output: unknown[] = []
    ;(value as unknown[]).forEach((item, index) => {
      const result = this.item['~run'](item, child(meta, String(index), value), run)
      if (result !== MISSING && result !== INVALID) output.push(result)
    })
    return output
  }

  /** At least `min` items. */
  min(min: number): this {
    return this.sizeCheck('min', (value: unknown[]) => value.length >= min, { min })
  }

  /** At most `max` items. */
  max(max: number): this {
    return this.sizeCheck('max', (value: unknown[]) => value.length <= max, { max })
  }

  /** Between `min` and `max` items. */
  between(min: number, max: number): this {
    return this.sizeCheck(
      'between',
      (value: unknown[]) => value.length >= min && value.length <= max,
      { min, max },
    )
  }

  /** Exactly `size` items. */
  size(size: number): this {
    return this.sizeCheck('size', (value: unknown[]) => value.length === size, { size })
  }

  /** No two items may be equal (Laravel's `distinct`; `'1'` equals `1`). */
  distinct(): this {
    return this.check('distinct', (value) => {
      const seen = new Set<string>()
      for (const item of value as unknown[]) {
        const key = typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item)
        if (seen.has(key)) return false
        seen.add(key)
      }
      return true
    })
  }
}

/**
 * An object with known fields (`v.object({ ... })`). Keys without a schema are left out of the
 * output, as Laravel's `validated()` returns only the fields that have rules.
 */
export class ObjectSchema<O = Record<string, unknown>, P extends boolean = false> extends Schema<
  O,
  P
> {
  declare readonly '~kind': 'object'
  protected readonly typeRule: string = 'object'
  /** The schema of each field. */
  readonly shape: Shape

  constructor(shape: Shape) {
    super()
    this.shape = shape
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return isPlainObject(value) ? value : INVALID
  }

  protected override children(value: unknown, meta: FieldMeta, run: Run): unknown {
    const input = value as Record<string, unknown>
    const output: Record<string, unknown> = {}
    for (const [key, schema] of Object.entries(this.shape)) {
      const result = schema['~run'](
        Object.hasOwn(input, key) ? input[key] : undefined,
        child(meta, key, input),
        run,
      )
      if (result !== MISSING && result !== INVALID) output[key] = result
    }
    return output
  }
}

/** An object with any keys and values of one schema (`v.record(v.integer())`). */
export class RecordSchema<O = Record<string, unknown>, P extends boolean = false> extends Schema<
  O,
  P
> {
  declare readonly '~kind': 'record'
  protected readonly typeRule: string = 'object'
  /** The schema of each value. */
  readonly values: AnySchemaType

  constructor(values: AnySchemaType) {
    super()
    this.values = values
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return isPlainObject(value) ? value : INVALID
  }

  protected override children(value: unknown, meta: FieldMeta, run: Run): unknown {
    const output: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const result = this.values['~run'](item, child(meta, key, value), run)
      if (result !== MISSING && result !== INVALID) output[key] = result
    }
    return output
  }
}

/**
 * The first of several schemas that passes (`v.union([v.integer(), v.string()])`). When none
 * passes, the field gets one message: "The X field is invalid."
 */
export class UnionSchema<O = unknown, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'union'
  protected readonly typeRule: string = 'any_of'
  /** The schemas, tried in order. */
  readonly options: readonly AnySchemaType[]

  constructor(options: readonly AnySchemaType[]) {
    super()
    this.options = options
  }

  protected coerce(value: unknown, meta: FieldMeta, run: Run): unknown {
    for (const option of this.options) {
      const attempt = run.fork()
      const result = option['~run'](value, meta, attempt)
      if (result !== INVALID && !attempt.hasIssues()) {
        run.adopt(attempt)
        return result
      }
    }
    return INVALID
  }
}

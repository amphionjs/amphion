import { type FieldMeta, type Run, Schema } from './base.ts'

/** Any value (`v.any()`): only the presence rules apply. */
export class AnySchema<O = unknown, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'any'
  protected readonly typeRule: string = 'any_of'

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return value
  }
}

import type { StandardSchemaV1 } from '@standard-schema/spec'
import { MessageResolver, type ValidationMessages } from '../messages.ts'
import type { Rebrand } from './kinds.ts'

/** Returned by a schema run when the field is absent and may be left out of the output. */
export const MISSING: unique symbol = Symbol('amphion.validator.missing')
/** Returned by a schema run when the value failed its type check. */
export const INVALID: unique symbol = Symbol('amphion.validator.invalid')

/** Where a value sits in the input: what rules and messages need to know. */
export interface FieldMeta {
  /** The dot path of the field: `items.0.name`. */
  readonly path: string
  /** The field's own key: `name`. */
  readonly name: string
  /** The whole input. */
  readonly data: unknown
  /** The object or list that holds the field. */
  readonly parent: unknown
}

/** A custom rule, like Laravel's `ValidationRule`: call `fail()` with a message to fail. */
export interface ValidationRule {
  validate(attribute: string, value: unknown, fail: (message: string) => void): void | Promise<void>
}

/** A closure rule, like Laravel's closure rules. */
export type RuleClosure = (
  attribute: string,
  value: unknown,
  fail: (message: string) => void,
) => void | Promise<void>

/** Message values for a rule, computed when it fails. */
export type RuleParams =
  | Readonly<Record<string, unknown>>
  | ((meta: FieldMeta, run: Run) => Readonly<Record<string, unknown>>)

/** One step of a schema: a check, an async check, a custom rule or a conversion. */
export type Step =
  | {
      readonly type: 'check'
      readonly rule: string
      /** Size rules have one message per kind of value (`min.string`). */
      readonly sized?: boolean
      readonly params?: RuleParams
      readonly test: (value: never, meta: FieldMeta, run: Run) => boolean
    }
  | {
      readonly type: 'async'
      readonly rule: string
      readonly params?: RuleParams
      readonly test: (value: never, meta: FieldMeta, run: Run) => Promise<boolean>
    }
  | { readonly type: 'custom'; readonly rule: ValidationRule | RuleClosure }
  | { readonly type: 'map'; readonly fn: (value: never) => unknown }

/** A rule that decides whether a field is required, from the rest of the input. */
export interface Condition {
  readonly rule: string
  readonly params?: RuleParams
  /** True when the condition makes the field required (or prohibited). */
  readonly applies: (meta: FieldMeta, run: Run) => boolean
}

/** The settings of a schema. Schemas never change: every method returns a copy. */
export interface SchemaState {
  readonly steps: readonly Step[]
  readonly nullable: boolean
  readonly sometimes: boolean
  readonly bail: boolean
  readonly fallback: unknown
  readonly requiredWhen: readonly Condition[]
  readonly prohibitedWhen: readonly Condition[]
}

const EMPTY_STATE: SchemaState = {
  steps: [],
  nullable: false,
  sometimes: false,
  bail: false,
  fallback: MISSING,
  requiredWhen: [],
  prohibitedWhen: [],
}

/** What every schema has; generic code takes schemas as this type. */
export interface SchemaLike {
  readonly '~types': { readonly output: unknown; readonly optional: boolean }
  '~run'(value: unknown, meta: FieldMeta, run: Run): unknown
}

/** The output type of a schema. */
export type Infer<S> = S extends { readonly '~types': { readonly output: infer O } } ? O : never
/** True when the schema's key may be missing from its object. */
export type IsOptional<S> = S extends { readonly '~types': { readonly optional: true } }
  ? true
  : false

interface Issue {
  readonly order: number
  readonly path: string
  readonly message: string
}

type DeferredTask = (fail: (meta: FieldMeta, message: string) => void) => Promise<void>

interface Pending {
  readonly order: number
  readonly task: DeferredTask
}

/** One validation run: the messages, the errors found so far, and the async checks waiting. */
export class Run {
  readonly data: unknown
  readonly messages: MessageResolver
  readonly #issues: Issue[] = []
  readonly #pending: Pending[] = []
  #order = 0

  constructor(data: unknown, messages: MessageResolver) {
    this.data = data
    this.messages = messages
  }

  /** Records a failed rule. */
  fail(meta: FieldMeta, rule: string, key: string, params?: RuleParams): void {
    this.#push(this.#order++, meta.path, this.#message(meta, rule, key, params))
  }

  /** Records a message from a custom rule. */
  failWith(meta: FieldMeta, message: string): void {
    this.#push(this.#order++, meta.path, this.messages.custom(meta.path, message))
  }

  /** Schedules async checks; their messages keep the place the field has now. */
  defer(task: DeferredTask): void {
    this.#pending.push({ order: this.#order++, task })
  }

  /** A separate run on the same input, to try a schema without recording its errors here. */
  fork(): Run {
    return new Run(this.data, this.messages)
  }

  /** True when this run has recorded errors (async checks not counted). */
  hasIssues(): boolean {
    return this.#issues.length > 0
  }

  /** How many errors this run has recorded so far (async checks not counted). */
  issueCount(): number {
    return this.#issues.length
  }

  /**
   * Takes over the errors and waiting checks of a {@link fork}. The waiting checks report into
   * this run when they finish.
   */
  adopt(child: Run): void {
    for (const issue of child.#issues) this.#push(this.#order++, issue.path, issue.message)
    for (const { task } of child.#pending) this.#pending.push({ order: this.#order++, task })
  }

  /** The message for a rule, as {@link fail} would record it. */
  messageFor(meta: FieldMeta, rule: string, key: string, params?: RuleParams): string {
    return this.#message(meta, rule, key, params)
  }

  /** Runs the async checks, then returns the messages by field in input order. */
  async finish(): Promise<Record<string, string[]>> {
    while (this.#pending.length > 0) {
      const batch = this.#pending.splice(0)
      await Promise.all(
        batch.map(({ order, task }) =>
          task((meta, message) => this.#push(order, meta.path, message)),
        ),
      )
    }
    const bag: Record<string, string[]> = {}
    for (const issue of this.#issues.sort((a, b) => a.order - b.order)) {
      const list = bag[issue.path]
      if (list) list.push(issue.message)
      else bag[issue.path] = [issue.message]
    }
    return bag
  }

  /** The value at a dot path of the input. */
  lookup(path: string): unknown {
    let value: unknown = this.data
    for (const segment of path.split('.')) {
      if (value === null || typeof value !== 'object') return undefined
      value = (value as Record<string, unknown>)[segment]
    }
    return value
  }

  #push(order: number, path: string, message: string): void {
    this.#issues.push({ order, path, message })
  }

  #message(meta: FieldMeta, rule: string, key: string, params?: RuleParams): string {
    const values = typeof params === 'function' ? params(meta, this) : (params ?? {})
    return this.messages.message(meta.path, rule, key, values)
  }
}

/** True when Laravel's `required` rule would fail: missing, null, blank text or an empty list. */
export function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  )
}

/**
 * The base of every schema. A field is required by default, as with Laravel's `required` rule:
 * missing, `null`, blank text and empty lists fail. `nullable()` allows `null`, `sometimes()`
 * lets the key be missing, and the `required*` conditions make it required only sometimes.
 *
 * Schemas are immutable: each method returns a new schema, so one can be shared and extended.
 */
export abstract class Schema<Output = unknown, Optional extends boolean = false> {
  declare readonly '~types': { readonly output: Output; readonly optional: Optional }

  /** @internal The schema's settings. */
  '~state': SchemaState = EMPTY_STATE

  /**
   * The Standard Schema interface, so other tools (form libraries, tRPC) accept Amphion
   * schemas.
   */
  get '~standard'(): StandardSchemaV1.Props<unknown, Output> {
    return {
      version: 1,
      vendor: 'amphion',
      validate: async (value: unknown): Promise<StandardSchemaV1.Result<Output>> => {
        const result = await runSchema(this, value, {})
        if (result.ok) return { value: result.value as Output }
        return {
          issues: Object.entries(result.errors).flatMap(([path, messages]) =>
            messages.map((message) => ({
              message,
              path:
                path === ''
                  ? []
                  : path.split('.').map((key) => (/^\d+$/.test(key) ? Number(key) : key)),
            })),
          ),
        }
      },
    }
  }

  /** The message key for this kind of value when the type check fails (`string`). */
  protected abstract readonly typeRule: string

  /** The size message kind (`string`, `numeric`, `array`, `file`), for size rules. */
  protected get sizeKind(): string {
    return 'numeric'
  }

  /**
   * Checks the type of a present, non-null value and converts it (form text to numbers and so
   * on). Returns {@link INVALID} when it is the wrong type.
   */
  protected abstract coerce(value: unknown, meta: FieldMeta, run: Run): unknown

  /** Validates children (list items, object fields). */
  protected children(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return value
  }

  /** @internal A copy of this schema with changed settings. */
  '~with'(change: Partial<SchemaState>): this {
    const copy = Object.create(Object.getPrototypeOf(this) as object) as this
    Object.assign(copy, this)
    copy['~state'] = { ...this['~state'], ...change }
    return copy
  }

  /** @internal A copy with one more step. */
  '~step'(step: Step): this {
    return this['~with']({ steps: [...this['~state'].steps, step] })
  }

  /**
   * Adds a check: `rule` names its message (`validation.<rule>`), and `test` gets the converted
   * value. Rule methods use it; it is public so apps can write macros.
   */
  check(
    rule: string,
    test: (value: never, meta: FieldMeta, run: Run) => boolean,
    params?: RuleParams,
  ): this {
    return this['~step']({ type: 'check', rule, test, params })
  }

  /** Adds a size check: its message depends on the kind of value (`min.string`). */
  protected sizeCheck(
    rule: string,
    test: (value: never, meta: FieldMeta, run: Run) => boolean,
    params: RuleParams,
  ): this {
    return this['~step']({ type: 'check', rule, sized: true, test, params })
  }

  /** Allows `null` (Laravel's `nullable`). Other rules are skipped for `null`. */
  nullable(): Rebrand<this, Output | null, Optional> {
    return this['~with']({ nullable: true }) as never
  }

  /** Validates the field only when its key is present (Laravel's `sometimes`). */
  sometimes(): Rebrand<this, Output, true> {
    return this['~with']({ sometimes: true }) as never
  }

  /** The value to use when the key is missing. The output key is then always set. */
  default(value: NonNullable<Output>): Rebrand<this, Output, false> {
    return this['~with']({ fallback: value }) as never
  }

  /** Stops at the first failed rule of this field (Laravel's `bail`). */
  bail(): this {
    return this['~with']({ bail: true })
  }

  /** Required when `other` (a dot path in the input) equals `value`, or one of the values. */
  requiredIf(other: string, value: unknown): Rebrand<this, Output, true> {
    const values = Array.isArray(value) ? value : [value]
    return this['~with']({
      requiredWhen: [
        ...this['~state'].requiredWhen,
        {
          rule: 'required_if',
          applies: (_meta, run) => matches(run.lookup(other), values),
          params: (_meta, run) => ({
            other: run.messages.attribute(other),
            value: values.join(', '),
          }),
        },
      ],
    }) as never
  }

  /** Required unless `other` equals `value`, or one of the values. */
  requiredUnless(other: string, value: unknown): Rebrand<this, Output, true> {
    const values = Array.isArray(value) ? value : [value]
    return this['~with']({
      requiredWhen: [
        ...this['~state'].requiredWhen,
        {
          rule: 'required_unless',
          applies: (_meta, run) => !matches(run.lookup(other), values),
          params: (_meta, run) => ({ other: run.messages.attribute(other), values }),
        },
      ],
    }) as never
  }

  /** Required when any of the other fields (dot paths) is present and not empty. */
  requiredWith(...others: string[]): Rebrand<this, Output, true> {
    return this['~with']({
      requiredWhen: [
        ...this['~state'].requiredWhen,
        {
          rule: 'required_with',
          applies: (_meta, run) => others.some((other) => !isEmpty(run.lookup(other))),
          params: (_meta, run) => ({
            values: others.map((other) => run.messages.attribute(other)),
          }),
        },
      ],
    }) as never
  }

  /** Required when any of the other fields (dot paths) is missing or empty. */
  requiredWithout(...others: string[]): Rebrand<this, Output, true> {
    return this['~with']({
      requiredWhen: [
        ...this['~state'].requiredWhen,
        {
          rule: 'required_without',
          applies: (_meta, run) => others.some((other) => isEmpty(run.lookup(other))),
          params: (_meta, run) => ({
            values: others.map((other) => run.messages.attribute(other)),
          }),
        },
      ],
    }) as never
  }

  /** The field must be missing or empty (Laravel's `prohibited`). */
  prohibited(): Rebrand<this, Output, true> {
    return prohibit(this, { rule: 'prohibited', applies: () => true })
  }

  /** The field must be missing or empty when `other` equals `value` (or one of the values). */
  prohibitedIf(other: string, value: unknown): Rebrand<this, Output, true> {
    const values = Array.isArray(value) ? value : [value]
    return prohibit(this, {
      rule: 'prohibited_if',
      applies: (_meta, run) => matches(run.lookup(other), values),
      params: (_meta, run) => ({ other: run.messages.attribute(other), value: values.join(', ') }),
    })
  }

  /** The field must be missing or empty unless `other` equals `value` (or one of the values). */
  prohibitedUnless(other: string, value: unknown): Rebrand<this, Output, true> {
    const values = Array.isArray(value) ? value : [value]
    return prohibit(this, {
      rule: 'prohibited_unless',
      applies: (_meta, run) => !matches(run.lookup(other), values),
      params: (_meta, run) => ({ other: run.messages.attribute(other), values }),
    })
  }

  /** The value must be one of the given values (Laravel's `in`). */
  in(values: readonly NonNullable<Output>[]): this {
    return this.check('in', (value) => values.some((item) => looseEqual(item, value)))
  }

  /** The value must not be one of the given values (Laravel's `not_in`). */
  notIn(values: readonly NonNullable<Output>[]): this {
    return this.check('not_in', (value) => !values.some((item) => looseEqual(item, value)))
  }

  /** The value must equal another field's (a dot path in the input). */
  same(other: string): this {
    return this.check(
      'same',
      (value, _meta, run) => looseEqual(run.lookup(other), value),
      (_m, run) => ({
        other: run.messages.attribute(other),
      }),
    )
  }

  /** The value must differ from another field's (a dot path in the input). */
  different(other: string): this {
    return this.check(
      'different',
      (value, _meta, run) => !looseEqual(run.lookup(other), value),
      (_m, run) => ({ other: run.messages.attribute(other) }),
    )
  }

  /**
   * A matching `<field>_confirmation` field must be present (Laravel's `confirmed`), or the
   * named field.
   */
  confirmed(field?: string): this {
    return this.check('confirmed', (value, meta) => {
      const parent = meta.parent as Record<string, unknown> | null
      const confirmation = parent?.[field ?? `${meta.name}_confirmation`]
      return looseEqual(confirmation, value)
    })
  }

  /**
   * A custom rule: a closure `(attribute, value, fail) => …` or a rule object with
   * `validate()`. It runs once the field's other rules pass, and may be async.
   */
  rule(rule: ValidationRule | RuleClosure): this {
    return this['~step']({ type: 'custom', rule })
  }

  /**
   * Changes the output once the value is valid. Later rules see the new value.
   *
   * ```ts
   * v.string().transform((slug) => slug.split('/'))
   * ```
   */
  transform<T>(
    fn: (value: NonNullable<Output>) => T,
  ): Rebrand<this, T | Extract<Output, null>, Optional> {
    return this['~step']({ type: 'map', fn: fn as never }) as never
  }

  /** @internal Validates one value. Returns the output, {@link MISSING} or {@link INVALID}. */
  '~run'(value: unknown, meta: FieldMeta, run: Run): unknown {
    const state = this['~state']
    const empty = isEmpty(value)

    for (const condition of state.prohibitedWhen) {
      if (!condition.applies(meta, run)) continue
      if (empty) return value === undefined ? MISSING : value
      run.fail(meta, condition.rule, condition.rule, condition.params)
      return INVALID
    }
    if (state.prohibitedWhen.length > 0 && value === undefined) return MISSING

    let required = !state.sometimes
    let requiredRule: Condition | undefined
    if (state.requiredWhen.length > 0) {
      requiredRule = state.requiredWhen.find((condition) => condition.applies(meta, run))
      required = requiredRule !== undefined
    }

    if (value === undefined) {
      if (state.fallback !== MISSING) return state.fallback
      if (!required) return MISSING
    }
    if (value === null && state.nullable) return null
    if (required && empty) {
      if (value === undefined && state.fallback !== MISSING) return state.fallback
      const rule = requiredRule?.rule ?? 'required'
      run.fail(meta, rule, rule, requiredRule?.params)
      return INVALID
    }
    if (value === undefined) return MISSING

    let current = this.coerce(value, meta, run)
    if (current === INVALID) {
      run.fail(meta, this.typeRule, this.typeRule)
      return INVALID
    }

    // Fields and items first. Checks see the input (a list's size counts every item sent),
    // while the first conversion gets the validated output of the fields and items.
    const before = run.issueCount()
    const output = this.children(current, meta, run)
    let failed = run.issueCount() > before
    let converted = false

    // Steps run in order. A failed check stops the conversions after it (they may expect a
    // valid value), and the async and custom rules wait until the sync rules all pass; each
    // gets the value as it was at its place in the chain.
    const later: Deferred[] = []
    for (const step of state.steps) {
      if (step.type === 'map') {
        if (failed) break
        current = step.fn((converted ? current : output) as never)
        converted = true
      } else if (step.type === 'check') {
        if (!step.test(current as never, meta, run)) {
          const key = step.sized ? `${step.rule}.${this.sizeKind}` : step.rule
          run.fail(meta, step.rule, key, step.params)
          failed = true
          if (state.bail) break
        }
      } else {
        later.push({ step, value: converted ? current : output })
      }
    }

    if (failed) return INVALID
    if (later.length > 0) deferSteps(state.bail, later, meta, run)
    return converted ? current : output
  }
}

interface Deferred {
  readonly step: Step
  readonly value: unknown
}

function deferSteps(bail: boolean, steps: readonly Deferred[], meta: FieldMeta, run: Run): void {
  run.defer(async (fail) => {
    for (const { step, value } of steps) {
      if (step.type === 'async') {
        if (!(await step.test(value as never, meta, run))) {
          fail(meta, run.messageFor(meta, step.rule, step.rule, step.params))
          if (bail) return
        }
      } else if (step.type === 'custom') {
        const messages: string[] = []
        const report = (message: string) => messages.push(message)
        const rule = step.rule
        if (typeof rule === 'function') await rule(meta.path, value, report)
        else await rule.validate(meta.path, value, report)
        for (const message of messages) fail(meta, run.messages.custom(meta.path, message))
        if (messages.length > 0 && bail) return
      }
    }
  })
}

/** The outcome of {@link runSchema}. */
export type RunResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly errors: Record<string, string[]> }

/** Validates data against a schema. The root has the empty path. */
export async function runSchema(
  schema: SchemaLike,
  data: unknown,
  options: ValidationMessages,
): Promise<RunResult> {
  const run = new Run(data, new MessageResolver(options))
  const value = schema['~run'](data, { path: '', name: '', data, parent: undefined }, run)
  const errors = await run.finish()
  if (Object.keys(errors).length > 0 || value === INVALID) return { ok: false, errors }
  return { ok: true, value: value === MISSING ? undefined : value }
}

/** Equality for form values: `'1'` equals `1`, as PHP's `==` does in Laravel's rules. */
export function looseEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null || a === undefined || b === undefined) return false
  if (typeof a === 'object' || typeof b === 'object') return false
  return String(a) === String(b)
}

function matches(value: unknown, values: readonly unknown[]): boolean {
  return values.some((item) => looseEqual(item, value))
}

function prohibit<S extends Schema<unknown, boolean>>(schema: S, condition: Condition): never {
  return schema['~with']({
    prohibitedWhen: [...schema['~state'].prohibitedWhen, condition],
    sometimes: true,
  }) as never
}

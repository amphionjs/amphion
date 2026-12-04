import type { QueryClause } from '@amphion/database'
import { type EagerConstraint, ModelQueryBuilder } from '../builder.ts'
import { type Model, type ModelClass, modelMeta } from '../model.ts'

/**
 * Base class of relations. A relation is a query builder on the related model, constrained to
 * the parent: `post.comments().where('approved', true).get()`. The constraints are added when
 * the query compiles, so copies of a relation query never apply them twice.
 */
export abstract class Relation<
  R extends Model,
  Result,
  O extends object = object,
> extends ModelQueryBuilder<R> {
  /** The model the relation belongs to. */
  readonly parent: Model
  /** The related model class. */
  readonly related: ModelClass<R>
  /** @internal The relation's keys and settings. */
  readonly options: O
  /** @internal Set while eager loading: the parents the query loads for. */
  eagerParents: Model[] | undefined = undefined

  constructor(parent: Model, related: ModelClass<R>, options: O) {
    super(related)
    this.parent = parent
    this.related = related
    this.options = options
  }

  protected override newInstance(): this {
    const Ctor = this.constructor as new (parent: Model, related: ModelClass<R>, options: O) => this
    return new Ctor(this.parent, this.related, this.options)
  }

  protected override relationClauses(): readonly QueryClause[] {
    const query = new ModelQueryBuilder(this.related)
    query.removedScopes = ['*']
    if (this.eagerParents !== undefined) this.addEagerConstraintsTo(query, this.eagerParents)
    else this.addConstraintsTo(query)
    return query.getClauses().filter((clause) => clause.kind !== 'from')
  }

  /** Constrains the query to the parent. */
  protected abstract addConstraintsTo(query: ModelQueryBuilder<R>): void

  /** Constrains the query to many parents, for eager loading. */
  protected abstract addEagerConstraintsTo(
    query: ModelQueryBuilder<R>,
    parents: readonly Model[],
  ): void

  /** Sets the relation's empty value on every parent (null, or an empty collection). */
  abstract initRelation(parents: readonly Model[], name: string): void

  /** Hands the eager loaded results to their parents. */
  abstract match(parents: readonly Model[], results: readonly R[], name: string): void

  /** Runs the relation's query for the parent: what `load()` sets. */
  abstract getResults(): Promise<Result>

  /**
   * A query on the related table linked to the parent's table, for `whereHas()` and
   * `withCount()`: `exists (select * from comments where comments.post_id = posts.id)`.
   */
  abstract existenceQuery(parentQuery: ModelQueryBuilder<Model>): ModelQueryBuilder<R>

  /** Switches the relation to eager loading for these parents. */
  addEagerConstraints(parents: readonly Model[]): this {
    this.eagerParents = [...parents]
    return this
  }

  /** @internal Loads the relation for many parents in one query. */
  async eagerLoad(
    parents: readonly Model[],
    name: string,
    constraint: EagerConstraint | undefined,
    nested: ReadonlyMap<string, EagerConstraint | undefined>,
  ): Promise<void> {
    const query = this.clone().addEagerConstraints(parents)
    constraint?.(query)
    for (const [path, nestedConstraint] of nested) {
      query.with(nestedConstraint === undefined ? path : { [path]: nestedConstraint })
    }
    const results = (await query.get()).all()
    this.initRelation(parents, name)
    this.match(parents, results, name)
  }

  /** The parent model. */
  getParent(): Model {
    return this.parent
  }

  /** The related model class. */
  getRelated(): ModelClass<R> {
    return this.related
  }
}

let aliases = 0

/**
 * The related model's query for `whereHas()` / `withCount()`. When the related table is the
 * parent's (a self-referencing relation such as `children()`), it gets an alias, as Laravel's
 * `laravel_reserved_N`, so the subquery does not compare a row with itself.
 */
export function existenceBase<R extends Model>(
  related: ModelClass<R>,
  parentQuery: ModelQueryBuilder<Model>,
): ModelQueryBuilder<R> {
  const query = related.query() as unknown as ModelQueryBuilder<R>
  if (modelMeta(related).table === modelMeta(parentQuery.model).table) {
    query.as(`laravel_reserved_${aliases++}`)
  }
  return query
}

/** The distinct, non-null values of an attribute across models. */
export function keysOf(models: readonly Model[], key: string): unknown[] {
  const seen = new Map<string, unknown>()
  for (const model of models) {
    const value = model.getAttribute(key)
    if (value !== null && value !== undefined) seen.set(String(value), value)
  }
  return [...seen.values()]
}

/** Groups models by the string value of an attribute (or of a value read by `read`). */
export function groupBy<R>(results: readonly R[], read: (result: R) => unknown): Map<string, R[]> {
  const groups = new Map<string, R[]>()
  for (const result of results) {
    const key = String(read(result))
    const list = groups.get(key)
    if (list) list.push(result)
    else groups.set(key, [result])
  }
  return groups
}

/**
 * The name of the method that called a relation factory, read from the stack, as Laravel does
 * with `debug_backtrace()`: `author() { return belongsTo(this, User) }` gives `author`.
 */
export function callerName(factory: (...args: never[]) => unknown): string | undefined {
  const holder: { stack?: string } = {}
  const limit = Error.stackTraceLimit
  Error.stackTraceLimit = 2
  Error.captureStackTrace(holder, factory)
  Error.stackTraceLimit = limit
  const frame = holder.stack?.split('\n')[1] ?? ''
  const match = /at (?:async )?(?:[\w$<>]+\.)?([\w$]+) [([]/.exec(frame)
  const name = match?.[1]
  return name === undefined || name === 'Object' || name === 'new' ? undefined : name
}

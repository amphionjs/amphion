import { type Collection, collect, Str } from '@amphion/core'
import {
  type Column,
  databaseManager,
  type LengthAwarePaginator,
  type Paginator,
  QueryBuilder,
  type QueryClause,
  type Row,
} from '@amphion/database'
import { ModelNotFoundException, OrmException } from './errors.ts'
import { type Model, type ModelClass, type ModelInput, modelMeta } from './model.ts'
import type { Relation } from './relations/relation.ts'
import { freshTimestamp } from './temporal.ts'

/** A constraint for an eager loaded relation: `with({ posts: (query) => query.latest() })`. */
// biome-ignore lint/suspicious/noExplicitAny: the query type depends on the relation.
export type EagerConstraint = (query: any) => unknown

/** What `with()` accepts: names (`'posts.comments'`), lists, or names with constraints. */
export type EagerLoadInput = string | readonly string[] | Readonly<Record<string, EagerConstraint>>

/**
 * The query builder of a model, like Laravel's Eloquent builder: every method of the database
 * query builder, with results as models, plus eager loading, relation queries (`whereHas`,
 * `withCount`), scopes and soft deletes.
 *
 * ```ts
 * const posts = await Post.query()
 *   .with('author')
 *   .whereHas('comments', (query) => query.where('approved', true))
 *   .latest()
 *   .paginate(15)
 * ```
 */
export class ModelQueryBuilder<M extends Model> extends QueryBuilder<M> {
  /** The model class. */
  readonly model: ModelClass<M>
  /** @internal The relations to eager load, by dotted path. */
  eagerLoads: Map<string, EagerConstraint | undefined> = new Map()
  /** @internal Global scopes turned off for this query; `'*'` for all of them. */
  removedScopes: string[] = []
  /** @internal The alias of the model's table in this query (self-referencing relation queries). */
  tableAlias: string | undefined = undefined

  constructor(model: ModelClass<M>) {
    const meta = modelMeta(model)
    super(databaseManager().connection(meta.connection), meta.table)
    this.model = model
    // Local scopes become methods: `static scopes = { active: (q) => ... }` → query.active().
    for (const [name, scope] of Object.entries(meta.scopes)) {
      if (name in this) {
        throw new OrmException(
          `The scope "${name}" of [${model.name}] would hide a query builder method.`,
        )
      }
      Object.defineProperty(this, name, {
        value: (...args: unknown[]) => {
          ;(scope as (query: unknown, ...rest: unknown[]) => unknown)(this, ...args)
          return this
        },
        enumerable: false,
        configurable: true,
      })
    }
  }

  protected override newInstance(): this {
    return new ModelQueryBuilder(this.model) as this
  }

  protected override newNestedQuery(): this {
    const nested = new ModelQueryBuilder(this.model)
    nested.removedScopes = ['*']
    return nested as this
  }

  override clone(): this {
    const copy = super.clone()
    copy.eagerLoads = new Map(this.eagerLoads)
    copy.removedScopes = [...this.removedScopes]
    // Scope methods are bound to their builder: give the copy its own.
    for (const name of Object.keys(modelMeta(this.model).scopes)) {
      Object.defineProperty(copy, name, {
        value: (...args: unknown[]) => {
          ;(modelMeta(this.model).scopes[name] as (query: unknown, ...rest: unknown[]) => unknown)(
            copy,
            ...args,
          )
          return copy
        },
        enumerable: false,
        configurable: true,
      })
    }
    return copy
  }

  /** `posts.title`, or the alias's column when the table has one. */
  qualifyColumn(column: string): string {
    return column.includes('.')
      ? column
      : `${this.tableAlias ?? modelMeta(this.model).table}.${column}`
  }

  /**
   * Gives the model's table an alias in this query (`from comments as c`), so it can be joined
   * with itself. Relation queries use it for self-referencing relations.
   */
  as(alias: string): this {
    this.tableAlias = alias
    return this.from(modelMeta(this.model).table, alias)
  }

  /** A new instance of the model, not saved. */
  newModelInstance(attributes: ModelInput<M> = {}): M {
    return new this.model(attributes)
  }

  // Scopes and relation constraints, added when the query compiles --------------------------------

  /** Clauses a relation adds to its query (joins, its foreign key). Relations override it. */
  protected relationClauses(): readonly QueryClause[] {
    return []
  }

  protected override clausesForCompile(): readonly QueryClause[] {
    const own = super.clausesForCompile()
    const relation = this.relationClauses()
    const scopes = this.#scopeClauses()
    if (relation.length === 0 && scopes.length === 0) return own
    const ownWheres = own.filter((clause) => clause.kind === 'where')
    const others = own.filter((clause) => clause.kind !== 'where')
    const relationWheres = relation.filter((clause) => clause.kind === 'where')
    const relationOthers = relation.filter((clause) => clause.kind !== 'where')
    // An `or` in the query's own wheres must not escape the scope's constraints.
    const hasOr = ownWheres.some((clause) => clause.method.startsWith('or'))
    const wheres = hasOr && ownWheres.length > 0 ? [this.groupWheres(ownWheres)] : ownWheres
    const scopeWheres = scopes.filter((clause) => clause.kind === 'where')
    const scopeOthers = scopes.filter((clause) => clause.kind !== 'where')
    return [
      ...others,
      ...relationOthers,
      ...scopeOthers,
      ...relationWheres,
      ...wheres,
      ...scopeWheres,
    ]
  }

  #scopeClauses(): QueryClause[] {
    if (this.removedScopes.includes('*')) return []
    const out: QueryClause[] = []
    for (const [name, scope] of modelMeta(this.model).globalScopes) {
      if (this.removedScopes.includes(name)) continue
      const query = new ModelQueryBuilder(this.model)
      query.removedScopes = ['*']
      query.tableAlias = this.tableAlias
      scope(query as unknown as ModelQueryBuilder<Model>)
      const clauses = query.getClauses().filter((clause) => clause.kind !== 'from')
      const wheres = clauses.filter((clause) => clause.kind === 'where')
      if (wheres.length > 0) out.push(this.groupWheres(wheres))
      out.push(...clauses.filter((clause) => clause.kind !== 'where'))
    }
    return out
  }

  /** Turns one global scope off for this query. */
  withoutGlobalScope(name: string): this {
    this.removedScopes.push(name)
    return this
  }

  /** Turns global scopes off for this query: all of them, or the named ones. */
  withoutGlobalScopes(names?: readonly string[]): this {
    this.removedScopes.push(...(names ?? ['*']))
    return this
  }

  /** The database query builder with the scopes applied, for queries that skip the model. */
  toBase(): QueryBuilder<Row> {
    return QueryBuilder.fromClauses(this.connection, this.clausesForCompile())
  }

  // Soft deletes -------------------------------------------------------------------------------

  #requireSoftDeletes(method: string): void {
    if (!modelMeta(this.model).softDeletes) {
      throw new OrmException(
        `${method}() needs soft deletes: add static softDeletes = true to [${this.model.name}].`,
      )
    }
  }

  /** Includes soft-deleted models. */
  withTrashed(include = true): this {
    this.#requireSoftDeletes('withTrashed')
    return include ? this.withoutGlobalScope('softDeletes') : this
  }

  /** Only soft-deleted models. */
  onlyTrashed(): this {
    this.withTrashed()
    return this.whereNotNull(this.qualifyColumn(modelMeta(this.model).deletedAt))
  }

  /** Leaves out soft-deleted models (the default; undoes `withTrashed()`). */
  withoutTrashed(): this {
    this.#requireSoftDeletes('withoutTrashed')
    this.removedScopes = this.removedScopes.filter((name) => name !== 'softDeletes')
    return this
  }

  // Results ------------------------------------------------------------------------------

  /** Turns rows into models, fires `retrieved`, and eager loads the `with()` relations. */
  protected override async hydrate(rows: Row[]): Promise<M[]> {
    const models = rows.map((row) => this.model.newFromBuilder(row) as M)
    for (const model of models) await model.fireModelEvent('retrieved')
    if (models.length > 0 && this.eagerLoads.size > 0) await this.eagerLoadRelations(models)
    return models
  }

  /** Limits the query to a primary key (or a list of them), like Laravel's `whereKey()`. */
  whereKey(id: unknown): this {
    const column = this.qualifyColumn(modelMeta(this.model).primaryKey)
    return Array.isArray(id) ? this.whereIn(column, id) : this.where(column, id)
  }

  /** The model with this primary key. */
  override find(id: unknown, columns?: readonly Column[]): Promise<M | undefined> {
    return this.clone()
      .where(this.qualifyColumn(modelMeta(this.model).primaryKey), id)
      .first(columns)
  }

  /** The model with this primary key, or `E_MODEL_NOT_FOUND`. */
  async findOrFail(id: unknown, columns?: readonly Column[]): Promise<M> {
    const model = await this.find(id, columns)
    if (model === undefined) throw new ModelNotFoundException(this.model.name, [id])
    return model
  }

  /** The models with these primary keys. */
  async findMany(ids: readonly unknown[], columns?: readonly Column[]): Promise<Collection<M>> {
    if (ids.length === 0) return collect<M>([])
    return this.clone()
      .whereIn(this.qualifyColumn(modelMeta(this.model).primaryKey), ids)
      .get(columns)
  }

  /** The first model, or `E_MODEL_NOT_FOUND` (a 404 in HTTP). */
  override async firstOrFail(columns?: readonly Column[]): Promise<M> {
    const model = await this.first(columns)
    if (model === undefined) throw new ModelNotFoundException(this.model.name)
    return model
  }

  /** The first model where `column` equals `value`. */
  firstWhere(column: string, value: unknown): Promise<M | undefined> {
    return this.clone().where(column, value).first()
  }

  /** A new model with the attributes, not saved. Relations override it to set their keys. */
  make(attributes: ModelInput<M> = {}): M {
    return this.newModelInstance(attributes)
  }

  /** Creates and saves a model. Mass assignment rules apply. */
  async create(attributes: ModelInput<M> = {}): Promise<M> {
    const model = this.make(attributes)
    await model.save()
    return model
  }

  /** Creates and saves a model without mass assignment protection. */
  async forceCreate(attributes: ModelInput<M> = {}): Promise<M> {
    const model = this.make()
    model.forceFill(attributes as ModelInput<Model>)
    await model.save()
    return model
  }

  /** The first model matching `attributes`, or a new one with `attributes` + `values`. */
  async firstOrNew(attributes: ModelInput<M>, values: ModelInput<M> = {}): Promise<M> {
    const found = await this.clone()
      .where(attributes as Record<string, unknown>)
      .first()
    return found ?? this.make({ ...attributes, ...values } as ModelInput<M>)
  }

  /** The first model matching `attributes`, or a new saved one with `attributes` + `values`. */
  async firstOrCreate(attributes: ModelInput<M>, values: ModelInput<M> = {}): Promise<M> {
    const found = await this.clone()
      .where(attributes as Record<string, unknown>)
      .first()
    return found ?? this.create({ ...attributes, ...values } as ModelInput<M>)
  }

  /** Updates the model matching `attributes` with `values`, or creates it. */
  async updateOrCreate(attributes: ModelInput<M>, values: ModelInput<M> = {}): Promise<M> {
    const model = await this.firstOrNew(attributes)
    model.fill(values as ModelInput<Model>)
    await model.save()
    return model
  }

  /** Paginates with the model's `perPage` (15 by default). */
  override paginate(
    perPage: number = modelMeta(this.model).perPage,
    options?: { pageName?: string; page?: number; columns?: readonly Column[] },
  ): Promise<LengthAwarePaginator<M>> {
    return super.paginate(perPage, options)
  }

  override simplePaginate(
    perPage: number = modelMeta(this.model).perPage,
    options?: { pageName?: string; page?: number; columns?: readonly Column[] },
  ): Promise<Paginator<M>> {
    return super.simplePaginate(perPage, options)
  }

  /** Chunks by the primary key. */
  override chunkById(
    size: number,
    callback: (rows: Collection<M>, page: number) => unknown,
    column: string = this.qualifyColumn(modelMeta(this.model).primaryKey),
    alias?: string,
  ): Promise<boolean> {
    return super.chunkById(size, callback, column, alias ?? modelMeta(this.model).primaryKey)
  }

  override lazyById(
    size = 1000,
    column: string = this.qualifyColumn(modelMeta(this.model).primaryKey),
  ): AsyncGenerator<M, void, undefined> {
    return super.lazyById(size, column)
  }

  // Writing without the model ------------------------------------------------------------

  /** A plain query on the table, without scopes or relation constraints, for inserts. */
  #insertQuery(): QueryBuilder<Row> {
    return QueryBuilder.fromClauses(this.connection, [
      { kind: 'from', method: 'from', args: [modelMeta(this.model).table] },
    ])
  }

  override insert(values: Row | readonly Row[]): Promise<boolean> {
    return this.#insertQuery().insert(values)
  }

  override insertGetId(values: Row, sequence?: string): Promise<number | string> {
    return this.#insertQuery().insertGetId(values, sequence ?? modelMeta(this.model).primaryKey)
  }

  override insertOrIgnore(values: Row | readonly Row[]): Promise<number> {
    return this.#insertQuery().insertOrIgnore(values)
  }

  /**
   * Inserts or updates rows by `uniqueBy`, like Eloquent's `upsert()`: `created_at` and
   * `updated_at` are filled in, and `updated_at` is updated on conflicts.
   */
  override upsert(
    values: Row | readonly Row[],
    uniqueBy: string | readonly string[],
    update?: readonly string[] | Row,
  ): Promise<number> {
    const { timestamps, createdAt, updatedAt } = modelMeta(this.model)
    const rows = (Array.isArray(values) ? values : [values as Row]).map((row) => {
      if (!timestamps) return row
      const now = freshTimestamp()
      return {
        ...(createdAt && !(createdAt in row) ? { [createdAt]: now } : {}),
        ...(updatedAt && !(updatedAt in row) ? { [updatedAt]: now } : {}),
        ...row,
      }
    })
    let columns = update
    if (timestamps && updatedAt && Array.isArray(update) && !update.includes(updatedAt)) {
      columns = [...update, updatedAt]
    }
    return this.#insertQuery().upsert(rows, uniqueBy, columns)
  }

  /** Updates the matching rows, setting `updated_at`. Model events do not fire. */
  override update(values: Row): Promise<number> {
    const { timestamps, updatedAt } = modelMeta(this.model)
    const withTimestamp =
      timestamps && updatedAt && !(updatedAt in values)
        ? { ...values, [updatedAt]: freshTimestamp() }
        : values
    return this.toBase().update(withTimestamp)
  }

  override increment(column: string, amount = 1, extra: Row = {}): Promise<number> {
    const { timestamps, updatedAt } = modelMeta(this.model)
    const withTimestamp =
      timestamps && updatedAt && !(updatedAt in extra)
        ? { ...extra, [updatedAt]: freshTimestamp() }
        : extra
    return this.toBase().increment(column, amount, withTimestamp)
  }

  override decrement(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.increment(column, -amount, extra)
  }

  /**
   * Deletes the matching rows; for soft-deleting models, sets `deleted_at`. Model events do not
   * fire: delete models one by one (`model.delete()`) for that.
   */
  override delete(id?: unknown): Promise<number> {
    const query =
      id === undefined
        ? this
        : this.clone().where(this.qualifyColumn(modelMeta(this.model).primaryKey), id)
    const meta = modelMeta(this.model)
    if (meta.softDeletes) return query.update({ [meta.deletedAt]: freshTimestamp() })
    return query.toBase().delete()
  }

  /** Deletes the matching rows for real, even for soft-deleting models. */
  forceDelete(): Promise<number> {
    return this.toBase().delete()
  }

  /** Restores the matching soft-deleted rows. */
  restore(): Promise<number> {
    this.#requireSoftDeletes('restore')
    return this.withTrashed().update({ [modelMeta(this.model).deletedAt]: null })
  }

  // Eager loading -----------------------------------------------------------------------------

  /**
   * Eager loads relations with the results, one query per relation and level:
   *
   * ```ts
   * Post.query().with('author', 'comments.user')
   * Post.query().with({ comments: (query) => query.where('approved', true) })
   * ```
   */
  with(...relations: EagerLoadInput[]): this {
    for (const entry of relations) {
      if (typeof entry === 'string') this.#addEagerLoad(entry, undefined)
      else if (Array.isArray(entry))
        for (const name of entry as readonly string[]) this.#addEagerLoad(name, undefined)
      else {
        for (const [name, constraint] of Object.entries(entry as Record<string, EagerConstraint>)) {
          this.#addEagerLoad(name, constraint)
        }
      }
    }
    return this
  }

  #addEagerLoad(path: string, constraint: EagerConstraint | undefined): void {
    const parts = path.split('.')
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('.')
      if (!this.eagerLoads.has(parent)) this.eagerLoads.set(parent, undefined)
    }
    this.eagerLoads.set(path, constraint)
  }

  /** Stops eager loading relations added earlier. */
  without(...relations: string[]): this {
    for (const name of relations) {
      for (const key of [...this.eagerLoads.keys()]) {
        if (key === name || key.startsWith(`${name}.`)) this.eagerLoads.delete(key)
      }
    }
    return this
  }

  /** Eager loads only these relations, dropping others. */
  withOnly(...relations: EagerLoadInput[]): this {
    this.eagerLoads.clear()
    return this.with(...relations)
  }

  /** @internal Loads the `with()` relations onto models. */
  async eagerLoadRelations(models: Model[]): Promise<void> {
    for (const [name, constraint] of this.eagerLoads) {
      if (name.includes('.')) continue
      const nested = new Map<string, EagerConstraint | undefined>()
      for (const [path, nestedConstraint] of this.eagerLoads) {
        if (path.startsWith(`${name}.`)) nested.set(path.slice(name.length + 1), nestedConstraint)
      }
      const relation = (models[0] as Model).related(name as never) as unknown as Relation<
        Model,
        unknown
      >
      await relation.eagerLoad(models, name, constraint, nested)
    }
  }

  // Relation queries -----------------------------------------------------------------------

  #relation(name: string): Relation<Model, unknown> {
    const model = this.newModelInstance()
    return model.related(name as never) as unknown as Relation<Model, unknown>
  }

  /**
   * Only models that have the relation: `has('comments')`, or with a count:
   * `has('comments', '>=', 3)`. Dotted names check nested relations.
   */
  has(
    relation: string,
    operator = '>=',
    count = 1,
    boolean: 'and' | 'or' = 'and',
    callback?: EagerConstraint,
  ): this {
    const [first, ...rest] = relation.split('.')
    const target = this.#relation(first as string)
    const exists = target.existenceQuery(this as unknown as ModelQueryBuilder<Model>)
    if (rest.length > 0) {
      ;(exists as ModelQueryBuilder<Model>).has(rest.join('.'), operator, count, 'and', callback)
    } else if (callback) {
      callback(exists)
    }
    const plainExists = rest.length > 0 || (operator === '>=' && count === 1)
    const noneExist = operator === '<' && count === 1
    if (plainExists || noneExist) {
      const negate = noneExist
      const method =
        boolean === 'or'
          ? negate
            ? 'orWhereNotExists'
            : 'orWhereExists'
          : negate
            ? 'whereNotExists'
            : 'whereExists'
      return this[method](exists)
    }
    return this.whereSubquery(
      exists.clone().select(this.connection.raw('count(*)')),
      operator,
      count,
      boolean,
    )
  }

  /** `has()` with constraints on the related models: `whereHas('comments', (q) => q.where('approved', true))`. */
  whereHas(relation: string, callback?: EagerConstraint, operator = '>=', count = 1): this {
    return this.has(relation, operator, count, 'and', callback)
  }

  orWhereHas(relation: string, callback?: EagerConstraint, operator = '>=', count = 1): this {
    return this.has(relation, operator, count, 'or', callback)
  }

  /** Only models without the relation. */
  doesntHave(relation: string, boolean: 'and' | 'or' = 'and', callback?: EagerConstraint): this {
    return this.has(relation, '<', 1, boolean, callback)
  }

  whereDoesntHave(relation: string, callback?: EagerConstraint): this {
    return this.doesntHave(relation, 'and', callback)
  }

  orWhereDoesntHave(relation: string, callback?: EagerConstraint): this {
    return this.doesntHave(relation, 'or', callback)
  }

  /** `whereHas()` with one condition: `whereRelation('comments', 'approved', true)`. */
  whereRelation(relation: string, column: string, operator: unknown, value?: unknown): this {
    return this.whereHas(relation, (query: ModelQueryBuilder<Model>) =>
      value === undefined
        ? query.where(column, operator)
        : query.where(column, String(operator), value),
    )
  }

  /**
   * Adds `{relation}_count` attributes: `withCount('comments')`, or with constraints and an
   * alias: `withCount({ 'comments as approved_count': (q) => q.where('approved', true) })`.
   */
  withCount(...relations: (string | Readonly<Record<string, EagerConstraint>>)[]): this {
    const entries: [string, EagerConstraint | undefined][] = []
    for (const entry of relations) {
      if (typeof entry === 'string') entries.push([entry, undefined])
      else entries.push(...Object.entries(entry))
    }
    if (!this.getClauses().some((clause) => clause.kind === 'select')) {
      this.select(`${modelMeta(this.model).table}.*`)
    }
    for (const [spec, constraint] of entries) {
      const [name, alias] = spec.split(/\s+as\s+/i) as [string, string | undefined]
      const exists = this.#relation(name).existenceQuery(
        this as unknown as ModelQueryBuilder<Model>,
      )
      constraint?.(exists)
      this.selectSub(
        exists.clone().select(this.connection.raw('count(*)')),
        alias ?? `${Str.snake(name)}_count`,
      )
    }
    return this
  }
}

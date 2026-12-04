import { type Collection, collect } from '@amphion/core'
import type { QueryClause, Row } from '@amphion/database'
import { ModelQueryBuilder } from '../builder.ts'
import { Model, type ModelInput } from '../model.ts'
import { freshTimestamp } from '../temporal.ts'
import { existenceBase, groupBy, keysOf, Relation } from './relation.ts'

/** The keys and pivot settings of a many-to-many relation. */
export interface BelongsToManyOptions {
  /** The pivot table: `role_user`. */
  table: string
  /** The pivot column pointing at the parent: `user_id`. */
  foreignPivotKey: string
  /** The pivot column pointing at the related model: `role_id`. */
  relatedPivotKey: string
  parentKey: string
  relatedKey: string
  /** Extra pivot columns to load (`withPivot()`). */
  pivotColumns: string[]
  /** Maintain `created_at` / `updated_at` on the pivot rows (`withTimestamps()`). */
  timestamps: boolean
  /** Conditions on pivot columns (`wherePivot()`). */
  pivotWheres: [column: string, operator: string, value: unknown][]
  /** For morphToMany: the pivot's `*_type` column and the parent's morph class. */
  morphType?: { column: string; value: string }
}

/** What `sync()` changed. */
export interface SyncResult {
  attached: unknown[]
  detached: unknown[]
  updated: unknown[]
}

/** Ids for attach / detach / sync: one id, a model, a list, or ids mapped to pivot attributes. */
export type PivotIds =
  | unknown
  | readonly unknown[]
  | Readonly<Record<string | number, Record<string, unknown>>>

const PIVOT_PREFIX = 'pivot_'

/**
 * A many-to-many relation through a pivot table: `roles() { return belongsToMany(this, Role) }`.
 * Each loaded model has its pivot row in `model.pivot`.
 */
export class BelongsToMany<R extends Model> extends Relation<
  R,
  Collection<R>,
  BelongsToManyOptions
> {
  #pivot(column: string): string {
    return `${this.options.table}.${column}`
  }

  #pivotSelects(): string[] {
    const { foreignPivotKey, relatedPivotKey, pivotColumns, timestamps, morphType } = this.options
    const columns = new Set([foreignPivotKey, relatedPivotKey, ...pivotColumns])
    if (timestamps) {
      columns.add('created_at')
      columns.add('updated_at')
    }
    if (morphType) columns.add(morphType.column)
    return [...columns].map((column) => `${this.#pivot(column)} as ${PIVOT_PREFIX}${column}`)
  }

  protected override relationClauses(): readonly QueryClause[] {
    const query = new ModelQueryBuilder(this.related)
    query.removedScopes = ['*']
    const { relatedPivotKey, relatedKey, table } = this.options
    query.join(table, this.#pivot(relatedPivotKey), '=', this.qualifyColumn(relatedKey))
    if (!this.getClauses().some((clause) => clause.kind === 'select')) {
      query.select(`${this.qualifyColumn('*')}`)
    }
    query.addSelect(...this.#pivotSelects())
    if (this.eagerParents !== undefined) this.addEagerConstraintsTo(query, this.eagerParents)
    else this.addConstraintsTo(query)
    return query.getClauses().filter((clause) => clause.kind !== 'from')
  }

  #pivotConditions(query: ModelQueryBuilder<R>): void {
    for (const [column, operator, value] of this.options.pivotWheres) {
      query.where(this.#pivot(column), operator, value)
    }
    const type = this.options.morphType
    if (type) query.where(this.#pivot(type.column), type.value)
  }

  protected addConstraintsTo(query: ModelQueryBuilder<R>): void {
    query.where(
      this.#pivot(this.options.foreignPivotKey),
      this.parent.getAttribute(this.options.parentKey),
    )
    this.#pivotConditions(query)
  }

  protected addEagerConstraintsTo(query: ModelQueryBuilder<R>, parents: readonly Model[]): void {
    query.whereIn(
      this.#pivot(this.options.foreignPivotKey),
      keysOf(parents, this.options.parentKey),
    )
    this.#pivotConditions(query)
  }

  /** Moves the `pivot_*` columns of each row into the model's `pivot`. */
  protected override async hydrate(rows: Row[]): Promise<R[]> {
    const pivots: Record<string, unknown>[] = []
    const clean = rows.map((row) => {
      const pivot: Record<string, unknown> = {}
      const attributes: Row = {}
      for (const [key, value] of Object.entries(row)) {
        if (key.startsWith(PIVOT_PREFIX)) pivot[key.slice(PIVOT_PREFIX.length)] = value
        else attributes[key] = value
      }
      pivots.push(pivot)
      return attributes
    })
    const models = await super.hydrate(clean)
    models.forEach((model, index) => {
      model.setRelation('pivot', pivots[index] ?? {})
    })
    return models
  }

  async getResults(): Promise<Collection<R>> {
    const key = this.parent.getAttribute(this.options.parentKey)
    return key === null || key === undefined ? collect<R>([]) : this.get()
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, collect<R>([]))
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    const groups = groupBy(results, (result) => result.pivot?.[this.options.foreignPivotKey])
    for (const parent of parents) {
      parent.setRelation(
        name,
        collect(groups.get(String(parent.getAttribute(this.options.parentKey))) ?? []),
      )
    }
  }

  existenceQuery(parentQuery: ModelQueryBuilder<Model>): ModelQueryBuilder<R> {
    const query = existenceBase(this.related, parentQuery)
    query.join(
      this.options.table,
      this.#pivot(this.options.relatedPivotKey),
      '=',
      query.qualifyColumn(this.options.relatedKey),
    )
    query.whereColumn(
      this.#pivot(this.options.foreignPivotKey),
      '=',
      parentQuery.qualifyColumn(this.options.parentKey),
    )
    this.#pivotConditions(query)
    return query
  }

  // Settings ----------------------------------------------------------------------------------

  /** Loads extra pivot columns into `model.pivot`. */
  withPivot(...columns: (string | readonly string[])[]): this {
    this.options.pivotColumns.push(...columns.flat())
    return this
  }

  /** Fills `created_at` / `updated_at` on pivot rows, and loads them. */
  withTimestamps(): this {
    this.options.timestamps = true
    return this
  }

  /** Only pivot rows matching a condition. */
  wherePivot(column: string, operator: unknown, value?: unknown): this {
    this.options.pivotWheres.push(
      value === undefined ? [column, '=', operator] : [column, String(operator), value],
    )
    return this
  }

  // Changing the pivot table ------------------------------------------------------------------

  #pivotQuery() {
    const query = this.connection.table(this.options.table)
    query.where(this.options.foreignPivotKey, this.parent.getAttribute(this.options.parentKey))
    const type = this.options.morphType
    if (type) query.where(type.column, type.value)
    return query
  }

  #parse(ids: PivotIds): Map<string, { id: unknown; attributes: Record<string, unknown> }> {
    const out = new Map<string, { id: unknown; attributes: Record<string, unknown> }>()
    const add = (id: unknown, attributes: Record<string, unknown> = {}) => {
      const key = id instanceof Model ? id.getAttribute(this.options.relatedKey) : id
      out.set(String(key), { id: key, attributes })
    }
    if (Array.isArray(ids)) for (const id of ids) add(id)
    else if (ids instanceof Model || ids === null || typeof ids !== 'object') add(ids)
    else if (typeof (ids as { all?: unknown }).all === 'function') {
      for (const id of (ids as Collection<unknown>).all()) add(id)
    } else {
      for (const [id, attributes] of Object.entries(
        ids as Record<string, Record<string, unknown>>,
      )) {
        // Object keys are strings: '7' was the number 7, but '007' and huge ids stay strings.
        const number = Number(id)
        add(Number.isSafeInteger(number) && String(number) === id ? number : id, attributes)
      }
    }
    return out
  }

  #row(id: unknown, attributes: Record<string, unknown>): Row {
    const row: Row = {
      ...attributes,
      [this.options.foreignPivotKey]: this.parent.getAttribute(this.options.parentKey),
      [this.options.relatedPivotKey]: id,
    }
    const type = this.options.morphType
    if (type) row[type.column] = type.value
    if (this.options.timestamps) {
      const now = freshTimestamp()
      row.created_at ??= now
      row.updated_at ??= now
    }
    return row
  }

  /** Adds pivot rows: `user.roles().attach([1, 2])` or `attach({ 1: { expires: ... } })`. */
  async attach(ids: PivotIds, attributes: Record<string, unknown> = {}): Promise<void> {
    await this.#insertPivot([...this.#parse(ids).values()], attributes)
  }

  async #insertPivot(
    entries: readonly { id: unknown; attributes: Record<string, unknown> }[],
    attributes: Record<string, unknown> = {},
  ): Promise<void> {
    const rows = entries.map(({ id, attributes: own }) => this.#row(id, { ...attributes, ...own }))
    if (rows.length > 0) await this.connection.table(this.options.table).insert(rows)
  }

  /** Removes pivot rows: some (`detach([1, 2])`) or all (`detach()`). Returns how many. */
  async detach(ids?: PivotIds): Promise<number> {
    const query = this.#pivotQuery()
    if (ids !== undefined) {
      const keys = [...this.#parse(ids).values()].map((entry) => entry.id)
      if (keys.length === 0) return 0
      query.whereIn(this.options.relatedPivotKey, keys)
    }
    return query.delete()
  }

  /** Updates the pivot row of one related model. */
  async updateExistingPivot(id: unknown, attributes: Record<string, unknown>): Promise<number> {
    const values = { ...attributes }
    if (this.options.timestamps) values.updated_at ??= freshTimestamp()
    const key = id instanceof Model ? id.getAttribute(this.options.relatedKey) : id
    return this.#pivotQuery().where(this.options.relatedPivotKey, key).update(values)
  }

  /**
   * Makes the pivot rows match the ids: attaches the missing ones, detaches the others (unless
   * `detaching` is false), and updates the attributes of existing ones given as `{ id: attrs }`.
   */
  async sync(ids: PivotIds, detaching = true): Promise<SyncResult> {
    const wanted = this.#parse(ids)
    const current = (await this.#pivotQuery().pluck(this.options.relatedPivotKey)).all()
    const currentKeys = new Set(current.map(String))
    const result: SyncResult = { attached: [], detached: [], updated: [] }
    if (detaching) {
      const detach = current.filter((id) => !wanted.has(String(id)))
      if (detach.length > 0) {
        await this.detach(detach)
        result.detached.push(...detach)
      }
    }
    for (const [key, { id, attributes }] of wanted) {
      if (!currentKeys.has(key)) {
        await this.#insertPivot([{ id, attributes }])
        result.attached.push(id)
      } else if (Object.keys(attributes).length > 0) {
        if ((await this.updateExistingPivot(id, attributes)) > 0) result.updated.push(id)
      }
    }
    return result
  }

  /** `sync()` without detaching. */
  syncWithoutDetaching(ids: PivotIds): Promise<SyncResult> {
    return this.sync(ids, false)
  }

  /** Attaches the ids that are missing and detaches the ones present. */
  async toggle(ids: PivotIds): Promise<{ attached: unknown[]; detached: unknown[] }> {
    const wanted = this.#parse(ids)
    const current = new Set(
      (await this.#pivotQuery().pluck(this.options.relatedPivotKey)).all().map(String),
    )
    const attached: unknown[] = []
    const detached: unknown[] = []
    for (const [key, { id, attributes }] of wanted) {
      if (current.has(key)) detached.push(id)
      else {
        await this.#insertPivot([{ id, attributes }])
        attached.push(id)
      }
    }
    if (detached.length > 0) await this.detach(detached)
    return { attached, detached }
  }

  /** Saves a related model and attaches it. */
  async save(model: R, pivotAttributes: Record<string, unknown> = {}): Promise<R> {
    await model.save()
    await this.attach(model, pivotAttributes)
    return model
  }

  /** Creates a related model and attaches it. */
  override async create(
    attributes: ModelInput<R> = {},
    pivotAttributes: Record<string, unknown> = {},
  ): Promise<R> {
    const model = this.newModelInstance(attributes)
    await model.save()
    await this.attach(model, pivotAttributes)
    return model
  }
}

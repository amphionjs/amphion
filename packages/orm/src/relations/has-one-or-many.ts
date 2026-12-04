import { type Collection, collect } from '@amphion/core'
import type { ModelQueryBuilder } from '../builder.ts'
import type { Model, ModelInput } from '../model.ts'
import { existenceBase, groupBy, keysOf, Relation } from './relation.ts'

/** The keys of a has-one or has-many relation. */
export interface HasOptions {
  /** The column on the related table that points at the parent: `post_id`. */
  foreignKey: string
  /** The parent's column it points at: `id`. */
  localKey: string
  /** For morphOne / morphMany: the `*_type` column and the parent's morph class. */
  morphType?: { column: string; value: string }
}

/** Shared code of hasOne, hasMany, morphOne and morphMany. */
export abstract class HasOneOrMany<R extends Model, Result> extends Relation<
  R,
  Result,
  HasOptions
> {
  /** `comments.post_id`. */
  get qualifiedForeignKey(): string {
    return this.qualifyColumn(this.options.foreignKey)
  }

  /** The parent's key value. */
  getParentKey(): unknown {
    return this.parent.getAttribute(this.options.localKey)
  }

  protected addConstraintsTo(query: ModelQueryBuilder<R>): void {
    query.where(this.qualifiedForeignKey, this.getParentKey())
    query.whereNotNull(this.qualifiedForeignKey)
    this.#morphConstraint(query)
  }

  protected addEagerConstraintsTo(query: ModelQueryBuilder<R>, parents: readonly Model[]): void {
    query.whereIn(this.qualifiedForeignKey, keysOf(parents, this.options.localKey))
    this.#morphConstraint(query)
  }

  #morphConstraint(query: ModelQueryBuilder<R>): void {
    const type = this.options.morphType
    if (type) query.where(this.qualifyColumn(type.column), type.value)
  }

  /** The attributes that point a related model at the parent: the foreign key and morph type. */
  foreignAttributes(): Record<string, unknown> {
    const attributes: Record<string, unknown> = { [this.options.foreignKey]: this.getParentKey() }
    const type = this.options.morphType
    if (type) attributes[type.column] = type.value
    return attributes
  }

  /** Sets the foreign key (and morph type) on a related model. */
  protected setForeignAttributes(model: R): void {
    model.setAttribute(this.options.foreignKey, this.getParentKey())
    const type = this.options.morphType
    if (type) model.setAttribute(type.column, type.value)
  }

  /** A new related model pointing at the parent, not saved. */
  override make(attributes: ModelInput<R> = {}): R {
    const model = super.make(attributes)
    this.setForeignAttributes(model)
    return model
  }

  /** Creates several related models. */
  async createMany(records: readonly ModelInput<R>[]): Promise<Collection<R>> {
    const models: R[] = []
    for (const record of records) models.push(await this.create(record))
    return collect(models)
  }

  /** Points a model at the parent and saves it. */
  async save(model: R): Promise<R> {
    this.setForeignAttributes(model)
    await model.save()
    return model
  }

  /** Saves several models. */
  async saveMany(models: readonly R[]): Promise<R[]> {
    for (const model of models) await this.save(model)
    return [...models]
  }

  existenceQuery(parentQuery: ModelQueryBuilder<Model>): ModelQueryBuilder<R> {
    const query = existenceBase(this.related, parentQuery)
    query.whereColumn(
      query.qualifyColumn(this.options.foreignKey),
      '=',
      parentQuery.qualifyColumn(this.options.localKey),
    )
    const type = this.options.morphType
    if (type) query.where(query.qualifyColumn(type.column), type.value)
    return query
  }

  protected matchTo(
    parents: readonly Model[],
    results: readonly R[],
    name: string,
    many: boolean,
  ): void {
    const groups = groupBy(results, (result) => result.getAttribute(this.options.foreignKey))
    for (const parent of parents) {
      const found = groups.get(String(parent.getAttribute(this.options.localKey))) ?? []
      parent.setRelation(name, many ? collect(found) : (found[0] ?? null))
    }
  }
}

/** A one-to-many relation: `posts() { return hasMany(this, Post) }`. */
export class HasMany<R extends Model> extends HasOneOrMany<R, Collection<R>> {
  async getResults(): Promise<Collection<R>> {
    const key = this.getParentKey()
    return key === null || key === undefined ? collect<R>([]) : this.get()
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, collect<R>([]))
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    this.matchTo(parents, results, name, true)
  }
}

/** A one-to-one relation: `phone() { return hasOne(this, Phone) }`. */
export class HasOne<R extends Model> extends HasOneOrMany<R, R | null> {
  async getResults(): Promise<R | null> {
    const key = this.getParentKey()
    if (key === null || key === undefined) return null
    return (await this.first()) ?? null
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, null)
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    this.matchTo(parents, results, name, false)
  }
}

/** A polymorphic one-to-many relation: `comments() { return morphMany(this, Comment, 'commentable') }`. */
export class MorphMany<R extends Model> extends HasMany<R> {}

/** A polymorphic one-to-one relation: `image() { return morphOne(this, Image, 'imageable') }`. */
export class MorphOne<R extends Model> extends HasOne<R> {}

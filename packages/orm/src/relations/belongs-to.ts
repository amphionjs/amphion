import type { EagerConstraint, ModelQueryBuilder } from '../builder.ts'
import { OrmException } from '../errors.ts'
import { findModelClass, Model, type ModelClass, modelMeta, morphClassOf } from '../model.ts'
import { existenceBase, groupBy, keysOf, Relation } from './relation.ts'

/** The keys of a belongs-to relation. */
export interface BelongsToOptions {
  /** The parent's column that points at the related model: `user_id`. */
  foreignKey: string
  /** The related model's column it points at: `id`. */
  ownerKey: string
  /** The relation method's name, for `associate()`. */
  relationName: string | undefined
}

/** The inverse of hasOne / hasMany: `author() { return belongsTo(this, User, 'user_id') }`. */
export class BelongsTo<R extends Model> extends Relation<R, R | null, BelongsToOptions> {
  protected addConstraintsTo(query: ModelQueryBuilder<R>): void {
    query.where(
      this.qualifyColumn(this.options.ownerKey),
      this.parent.getAttribute(this.options.foreignKey),
    )
  }

  protected addEagerConstraintsTo(query: ModelQueryBuilder<R>, parents: readonly Model[]): void {
    query.whereIn(
      this.qualifyColumn(this.options.ownerKey),
      keysOf(parents, this.options.foreignKey),
    )
  }

  async getResults(): Promise<R | null> {
    const key = this.parent.getAttribute(this.options.foreignKey)
    if (key === null || key === undefined) return null
    return (await this.first()) ?? null
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, null)
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    const owners = groupBy(results, (result) => result.getAttribute(this.options.ownerKey))
    for (const parent of parents) {
      const owner = owners.get(String(parent.getAttribute(this.options.foreignKey)))?.[0]
      parent.setRelation(name, owner ?? null)
    }
  }

  /** Points the parent at a model (or a key), without saving: `post.author().associate(user)`. */
  associate(model: R | string | number | null): Model {
    const key = model instanceof Model ? model.getAttribute(this.options.ownerKey) : model
    this.parent.setAttribute(this.options.foreignKey, key)
    if (this.options.relationName !== undefined) {
      if (model instanceof Model) this.parent.setRelation(this.options.relationName, model)
      else this.parent.unsetRelation(this.options.relationName)
    }
    return this.parent
  }

  /** Clears the foreign key, without saving. */
  dissociate(): Model {
    this.parent.setAttribute(this.options.foreignKey, null)
    if (this.options.relationName !== undefined)
      this.parent.setRelation(this.options.relationName, null)
    return this.parent
  }

  existenceQuery(parentQuery: ModelQueryBuilder<Model>): ModelQueryBuilder<R> {
    const query = existenceBase(this.related, parentQuery)
    query.whereColumn(
      query.qualifyColumn(this.options.ownerKey),
      '=',
      parentQuery.qualifyColumn(this.options.foreignKey),
    )
    return query
  }
}

/** The keys of a morphTo relation. */
export interface MorphToOptions {
  /** `commentable_type` */
  typeColumn: string
  /** `commentable_id` */
  idColumn: string
  /** The related model's key, when it is not the primary key. */
  ownerKey: string | undefined
  relationName: string | undefined
}

/**
 * The inverse of morphOne / morphMany: `commentable() { return morphTo(this) }`. The `*_type`
 * column holds the related class's name (or its alias from `morphMapping()`).
 */
export class MorphTo extends Relation<Model, Model | null, MorphToOptions> {
  protected addConstraintsTo(): void {}

  protected addEagerConstraintsTo(): void {}

  /** The related model class, from the parent's type column. */
  relatedClass(
    type: unknown = this.parent.getAttribute(this.options.typeColumn),
  ): ModelClass | undefined {
    if (type === null || type === undefined || type === '') return undefined
    const Class = findModelClass(String(type))
    if (Class === undefined) {
      throw new OrmException(`Class [${String(type)}] of morphTo relation is unknown.`, {
        help: 'Register it with morphMapping({ alias: Model }), or import the model before loading the relation.',
      })
    }
    return Class
  }

  async getResults(): Promise<Model | null> {
    const Class = this.relatedClass()
    const id = this.parent.getAttribute(this.options.idColumn)
    if (Class === undefined || id === null || id === undefined) return null
    const key = this.options.ownerKey ?? modelMeta(Class).primaryKey
    return (await Class.query().where(Class.query().qualifyColumn(key), id).first()) ?? null
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, null)
  }

  match(): void {}

  override async eagerLoad(
    parents: readonly Model[],
    name: string,
    constraint: EagerConstraint | undefined,
    nested: ReadonlyMap<string, EagerConstraint | undefined>,
  ): Promise<void> {
    this.initRelation(parents, name)
    const byType = groupBy(parents, (parent) => parent.getAttribute(this.options.typeColumn))
    for (const [type, group] of byType) {
      const Class = this.relatedClass(type === 'null' || type === 'undefined' ? null : type)
      if (Class === undefined) continue
      const key = this.options.ownerKey ?? modelMeta(Class).primaryKey
      const query = Class.query()
      constraint?.(query)
      for (const [path, nestedConstraint] of nested) {
        query.with(nestedConstraint === undefined ? path : { [path]: nestedConstraint })
      }
      const results = await query
        .whereIn(query.qualifyColumn(key), keysOf(group, this.options.idColumn))
        .get()
      const owners = groupBy(results.all(), (result) => result.getAttribute(key))
      for (const parent of group) {
        parent.setRelation(
          name,
          owners.get(String(parent.getAttribute(this.options.idColumn)))?.[0] ?? null,
        )
      }
    }
  }

  /** Points the parent at a model, without saving. */
  associate(model: Model | null): Model {
    this.parent.setAttribute(this.options.idColumn, model?.getKey() ?? null)
    this.parent.setAttribute(
      this.options.typeColumn,
      model ? morphClassOf(model.constructor as ModelClass) : null,
    )
    if (this.options.relationName !== undefined)
      this.parent.setRelation(this.options.relationName, model)
    return this.parent
  }

  /** Clears the type and id, without saving. */
  dissociate(): Model {
    return this.associate(null)
  }

  existenceQuery(): ModelQueryBuilder<Model> {
    throw new OrmException('whereHas() and withCount() cannot query a morphTo relation.', {
      help: 'Query the related models directly, filtered by the *_type column.',
    })
  }
}

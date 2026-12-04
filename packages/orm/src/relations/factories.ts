import { Str } from '@amphion/core'
import {
  type Model,
  type ModelClass,
  modelMeta,
  morphClassOf,
  type ScopeMethods,
} from '../model.ts'
import { BelongsTo, MorphTo } from './belongs-to.ts'
import { BelongsToMany } from './belongs-to-many.ts'
import { HasManyThrough, HasOneThrough } from './has-many-through.ts'
import { HasMany, HasOne, MorphMany, MorphOne } from './has-one-or-many.ts'
import { callerName } from './relation.ts'

// biome-ignore lint/suspicious/noExplicitAny: constructors of any model subclass.
type AnyModelClass = typeof Model & (new (...args: any[]) => Model)

/** `User` → `user_id`. */
function foreignKeyOf(Class: AnyModelClass): string {
  return `${Str.snake(Class.name)}_${modelMeta(Class as ModelClass).primaryKey}`
}

function parentClass(parent: Model): ModelClass {
  return parent.constructor as ModelClass
}

/**
 * A one-to-many relation: the related table has a column pointing at this model.
 *
 * ```ts
 * comments() {
 *   return hasMany(this, Comment) // comments.post_id = posts.id
 * }
 * ```
 */
export function hasMany<C extends AnyModelClass>(
  parent: Model,
  related: C,
  foreignKey?: string,
  localKey?: string,
): HasMany<InstanceType<C>> & ScopeMethods<C> {
  return new HasMany(parent, related as unknown as ModelClass<InstanceType<C>>, {
    foreignKey: foreignKey ?? parent.getForeignKey(),
    localKey: localKey ?? parent.getKeyName(),
  }) as HasMany<InstanceType<C>> & ScopeMethods<C>
}

/** A one-to-one relation: the related table has a column pointing at this model. */
export function hasOne<C extends AnyModelClass>(
  parent: Model,
  related: C,
  foreignKey?: string,
  localKey?: string,
): HasOne<InstanceType<C>> & ScopeMethods<C> {
  return new HasOne(parent, related as unknown as ModelClass<InstanceType<C>>, {
    foreignKey: foreignKey ?? parent.getForeignKey(),
    localKey: localKey ?? parent.getKeyName(),
  }) as HasOne<InstanceType<C>> & ScopeMethods<C>
}

/**
 * The inverse of hasOne / hasMany: this model's table has a column pointing at the related one.
 * The column defaults to the relation method's name plus `_id`, as in Laravel:
 *
 * ```ts
 * user() {
 *   return belongsTo(this, User) // posts.user_id = users.id
 * }
 * author() {
 *   return belongsTo(this, User, 'user_id') // the name does not match the column
 * }
 * ```
 */
export function belongsTo<C extends AnyModelClass>(
  parent: Model,
  related: C,
  foreignKey?: string,
  ownerKey?: string,
): BelongsTo<InstanceType<C>> & ScopeMethods<C> {
  const relationName = callerName(belongsTo)
  const relatedMeta = modelMeta(related as ModelClass)
  return new BelongsTo(parent, related as unknown as ModelClass<InstanceType<C>>, {
    foreignKey:
      foreignKey ??
      (relationName
        ? `${Str.snake(relationName)}_${relatedMeta.primaryKey}`
        : foreignKeyOf(related)),
    ownerKey: ownerKey ?? relatedMeta.primaryKey,
    relationName,
  }) as BelongsTo<InstanceType<C>> & ScopeMethods<C>
}

/**
 * A many-to-many relation through a pivot table, named from both models in alphabetical order
 * (`role_user`) unless given.
 *
 * ```ts
 * roles() {
 *   return belongsToMany(this, Role).withPivot('expires_at').withTimestamps()
 * }
 * ```
 */
export function belongsToMany<C extends AnyModelClass>(
  parent: Model,
  related: C,
  table?: string,
  foreignPivotKey?: string,
  relatedPivotKey?: string,
  parentKey?: string,
  relatedKey?: string,
): BelongsToMany<InstanceType<C>> & ScopeMethods<C> {
  const pivot =
    table ?? [Str.snake(parentClass(parent).name), Str.snake(related.name)].sort().join('_')
  return new BelongsToMany(parent, related as unknown as ModelClass<InstanceType<C>>, {
    table: pivot,
    foreignPivotKey: foreignPivotKey ?? parent.getForeignKey(),
    relatedPivotKey: relatedPivotKey ?? foreignKeyOf(related),
    parentKey: parentKey ?? parent.getKeyName(),
    relatedKey: relatedKey ?? modelMeta(related as ModelClass).primaryKey,
    pivotColumns: [],
    timestamps: false,
    pivotWheres: [],
  }) as BelongsToMany<InstanceType<C>> & ScopeMethods<C>
}

/**
 * Related models through an intermediate model:
 *
 * ```ts
 * // Country → users.country_id → posts.user_id
 * posts() {
 *   return hasManyThrough(this, Post, User)
 * }
 * ```
 */
export function hasManyThrough<C extends AnyModelClass>(
  parent: Model,
  related: C,
  through: AnyModelClass,
  firstKey?: string,
  secondKey?: string,
  localKey?: string,
  secondLocalKey?: string,
): HasManyThrough<InstanceType<C>> & ScopeMethods<C> {
  return new HasManyThrough(parent, related as unknown as ModelClass<InstanceType<C>>, {
    through: through as ModelClass,
    firstKey: firstKey ?? parent.getForeignKey(),
    secondKey: secondKey ?? foreignKeyOf(through),
    localKey: localKey ?? parent.getKeyName(),
    secondLocalKey: secondLocalKey ?? modelMeta(through as ModelClass).primaryKey,
  }) as HasManyThrough<InstanceType<C>> & ScopeMethods<C>
}

/** One related model through an intermediate model. */
export function hasOneThrough<C extends AnyModelClass>(
  parent: Model,
  related: C,
  through: AnyModelClass,
  firstKey?: string,
  secondKey?: string,
  localKey?: string,
  secondLocalKey?: string,
): HasOneThrough<InstanceType<C>> & ScopeMethods<C> {
  return new HasOneThrough(parent, related as unknown as ModelClass<InstanceType<C>>, {
    through: through as ModelClass,
    firstKey: firstKey ?? parent.getForeignKey(),
    secondKey: secondKey ?? foreignKeyOf(through),
    localKey: localKey ?? parent.getKeyName(),
    secondLocalKey: secondLocalKey ?? modelMeta(through as ModelClass).primaryKey,
  }) as HasOneThrough<InstanceType<C>> & ScopeMethods<C>
}

/**
 * A polymorphic one-to-many relation. The related table has `{name}_type` and `{name}_id`:
 *
 * ```ts
 * comments() {
 *   return morphMany(this, Comment, 'commentable')
 * }
 * ```
 */
export function morphMany<C extends AnyModelClass>(
  parent: Model,
  related: C,
  name: string,
  type?: string,
  id?: string,
  localKey?: string,
): MorphMany<InstanceType<C>> & ScopeMethods<C> {
  return new MorphMany(parent, related as unknown as ModelClass<InstanceType<C>>, {
    foreignKey: id ?? `${name}_id`,
    localKey: localKey ?? parent.getKeyName(),
    morphType: { column: type ?? `${name}_type`, value: morphClassOf(parentClass(parent)) },
  }) as MorphMany<InstanceType<C>> & ScopeMethods<C>
}

/** A polymorphic one-to-one relation. */
export function morphOne<C extends AnyModelClass>(
  parent: Model,
  related: C,
  name: string,
  type?: string,
  id?: string,
  localKey?: string,
): MorphOne<InstanceType<C>> & ScopeMethods<C> {
  return new MorphOne(parent, related as unknown as ModelClass<InstanceType<C>>, {
    foreignKey: id ?? `${name}_id`,
    localKey: localKey ?? parent.getKeyName(),
    morphType: { column: type ?? `${name}_type`, value: morphClassOf(parentClass(parent)) },
  }) as MorphOne<InstanceType<C>> & ScopeMethods<C>
}

/**
 * The inverse of morphOne / morphMany. The name defaults to the method's name:
 *
 * ```ts
 * commentable() {
 *   return morphTo(this) // commentable_type, commentable_id
 * }
 * ```
 */
export function morphTo<R extends Model = Model>(
  parent: Model,
  name?: string,
  type?: string,
  id?: string,
  ownerKey?: string,
): MorphTo & { getResults(): Promise<R | null> } {
  const relationName = name ?? callerName(morphTo)
  if (relationName === undefined) {
    throw new Error(
      'morphTo() could not tell the relation name; pass it: morphTo(this, "commentable").',
    )
  }
  const Base = parent.constructor as unknown as typeof Model
  return new MorphTo(parent, Base as unknown as ModelClass, {
    typeColumn: type ?? `${Str.snake(relationName)}_type`,
    idColumn: id ?? `${Str.snake(relationName)}_id`,
    ownerKey,
    relationName,
  }) as MorphTo & { getResults(): Promise<R | null> }
}

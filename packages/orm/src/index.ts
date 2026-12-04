/// <reference lib="esnext.temporal" preserve="true" />
/**
 * @amphion/orm: Eloquent-style models for the Amphion framework. Models with casts, mass
 * assignment protection, dirty tracking, events, observers, scopes and soft deletes;
 * relations with eager loading; factories; API resources; route model binding.
 */

export { type EagerConstraint, type EagerLoadInput, ModelQueryBuilder } from './builder.ts'
export {
  type BuiltInCast,
  type Cast,
  type Casts,
  type CastsAttributes,
  castForAssignment,
  castFromDatabase,
  castToDatabase,
} from './casts.ts'
export {
  LazyLoadingViolationException,
  MassAssignmentException,
  ModelNotFoundException,
  OrmException,
  RelationNotFoundException,
} from './errors.ts'
export {
  type AnyFactory,
  Factory,
  type FactoryState,
  type ManyModels,
  type SequenceInfo,
  type SequenceState,
} from './factory.ts'
export {
  type AttributeKeys,
  type FactoryOf,
  findModelClass,
  type GlobalScope,
  isRelation,
  Model,
  type ModelAttributes,
  type ModelClass,
  type ModelEvent,
  type ModelInput,
  type ModelListener,
  type ModelMeta,
  type ModelStatics,
  modelMeta,
  morphClassOf,
  morphMapping,
  type ObserverClass,
  type QueryFor,
  type RelationNames,
  type RelationResult,
  type ScopeMethods,
} from './model.ts'
export { OrmServiceProvider } from './provider.ts'
export {
  BelongsTo,
  type BelongsToOptions,
  MorphTo,
  type MorphToOptions,
} from './relations/belongs-to.ts'
export {
  BelongsToMany,
  type BelongsToManyOptions,
  type PivotIds,
  type SyncResult,
} from './relations/belongs-to-many.ts'
export {
  belongsTo,
  belongsToMany,
  hasMany,
  hasManyThrough,
  hasOne,
  hasOneThrough,
  morphMany,
  morphOne,
  morphTo,
} from './relations/factories.ts'
export { HasManyThrough, HasOneThrough, type ThroughOptions } from './relations/has-many-through.ts'
export {
  HasMany,
  HasOne,
  HasOneOrMany,
  type HasOptions,
  MorphMany,
  MorphOne,
} from './relations/has-one-or-many.ts'
export { Relation } from './relations/relation.ts'
export {
  JsonResource,
  type MissingValue,
  type ResourceClass,
  ResourceCollection,
} from './resource.ts'
export { freshTimestamp, isInstant, isPlainDate, toInstant, toPlainDate } from './temporal.ts'

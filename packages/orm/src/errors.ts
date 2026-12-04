import { Exception } from '@amphion/core'

/**
 * `findOrFail()` / `firstOrFail()` found no model, like Laravel's `ModelNotFoundException`.
 * A 404 when it reaches the HTTP layer.
 */
export class ModelNotFoundException extends Exception {
  static override status = 404
  static override code: string | undefined = 'E_MODEL_NOT_FOUND'

  /** The model class's name. */
  readonly model: string
  /** The ids that were looked up. */
  readonly ids: readonly unknown[]

  constructor(model: string, ids: readonly unknown[] = []) {
    super(
      ids.length > 0
        ? `No query results for model [${model}] ${ids.map(String).join(', ')}.`
        : `No query results for model [${model}].`,
    )
    this.model = model
    this.ids = ids
  }
}

/** Mass assignment of an attribute that is not fillable, while `preventSilentlyDiscardingAttributes()` is on. */
export class MassAssignmentException extends Exception {
  static override code: string | undefined = 'E_MASS_ASSIGNMENT'
  static override help: string | undefined =
    "Add the attribute to the model's static fillable list, or use forceFill()."
}

/** A relation was read with `getRelation()` before it was loaded, while lazy loading is prevented. */
export class LazyLoadingViolationException extends Exception {
  static override code: string | undefined = 'E_LAZY_LOADING'
  static override help: string | undefined =
    "Eager load it with Model.query().with('relation'), or load it first with await model.load('relation')."
}

/** A relation name that is not a relation method of the model. */
export class RelationNotFoundException extends Exception {
  static override code: string | undefined = 'E_RELATION_NOT_FOUND'
}

/** A model or ORM feature was used in a way that cannot work. */
export class OrmException extends Exception {
  static override code: string | undefined = 'E_ORM'
}

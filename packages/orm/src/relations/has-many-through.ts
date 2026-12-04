import { type Collection, collect } from '@amphion/core'
import type { QueryClause, Row } from '@amphion/database'
import { ModelQueryBuilder } from '../builder.ts'
import { OrmException } from '../errors.ts'
import { type Model, type ModelClass, modelMeta } from '../model.ts'
import { groupBy, keysOf, Relation } from './relation.ts'

/** The keys of a has-many-through relation: Country → User → Post. */
export interface ThroughOptions {
  /** The intermediate model: `User`. */
  through: ModelClass
  /** The intermediate table's column pointing at the parent: `users.country_id`. */
  firstKey: string
  /** The related table's column pointing at the intermediate model: `posts.user_id`. */
  secondKey: string
  /** The parent's key: `countries.id`. */
  localKey: string
  /** The intermediate model's key: `users.id`. */
  secondLocalKey: string
}

const THROUGH_KEY = 'laravel_through_key'
const throughKeys = new WeakMap<Model, unknown>()

/** Shared code of hasManyThrough and hasOneThrough. */
abstract class HasThrough<R extends Model, Result> extends Relation<R, Result, ThroughOptions> {
  #throughColumn(column: string): string {
    return `${modelMeta(this.options.through).table}.${column}`
  }

  protected override relationClauses(): readonly QueryClause[] {
    const query = new ModelQueryBuilder(this.related)
    query.removedScopes = ['*']
    const through = modelMeta(this.options.through)
    query.join(
      through.table,
      this.#throughColumn(this.options.secondLocalKey),
      '=',
      this.qualifyColumn(this.options.secondKey),
    )
    if (!this.getClauses().some((clause) => clause.kind === 'select'))
      query.select(this.qualifyColumn('*'))
    query.addSelect(`${this.#throughColumn(this.options.firstKey)} as ${THROUGH_KEY}`)
    if (through.softDeletes) query.whereNull(this.#throughColumn(through.deletedAt))
    if (this.eagerParents !== undefined) this.addEagerConstraintsTo(query, this.eagerParents)
    else this.addConstraintsTo(query)
    return query.getClauses().filter((clause) => clause.kind !== 'from')
  }

  protected addConstraintsTo(query: ModelQueryBuilder<R>): void {
    query.where(
      this.#throughColumn(this.options.firstKey),
      this.parent.getAttribute(this.options.localKey),
    )
  }

  protected addEagerConstraintsTo(query: ModelQueryBuilder<R>, parents: readonly Model[]): void {
    query.whereIn(
      this.#throughColumn(this.options.firstKey),
      keysOf(parents, this.options.localKey),
    )
  }

  protected override async hydrate(rows: Row[]): Promise<R[]> {
    const keys = rows.map((row) => row[THROUGH_KEY])
    const models = await super.hydrate(
      rows.map((row) => {
        const { [THROUGH_KEY]: _key, ...rest } = row
        return rest
      }),
    )
    models.forEach((model, index) => {
      throughKeys.set(model, keys[index])
    })
    return models
  }

  protected matchTo(
    parents: readonly Model[],
    results: readonly R[],
    name: string,
    many: boolean,
  ): void {
    const groups = groupBy(results, (result) => throughKeys.get(result))
    for (const parent of parents) {
      const found = groups.get(String(parent.getAttribute(this.options.localKey))) ?? []
      parent.setRelation(name, many ? collect(found) : (found[0] ?? null))
    }
  }

  existenceQuery(parentQuery: ModelQueryBuilder<Model>): ModelQueryBuilder<R> {
    const parentTable = modelMeta(parentQuery.model).table
    if (
      modelMeta(this.related).table === parentTable ||
      modelMeta(this.options.through).table === parentTable
    ) {
      throw new OrmException(
        'whereHas() and withCount() cannot query a through relation that reaches its own table.',
      )
    }
    const query = this.related.query() as unknown as ModelQueryBuilder<R>
    query.join(
      modelMeta(this.options.through).table,
      this.#throughColumn(this.options.secondLocalKey),
      '=',
      this.qualifyColumn(this.options.secondKey),
    )
    query.whereColumn(
      this.#throughColumn(this.options.firstKey),
      '=',
      parentQuery.qualifyColumn(this.options.localKey),
    )
    return query
  }
}

/** Related models through an intermediate one: `posts() { return hasManyThrough(this, Post, User) }` on Country. */
export class HasManyThrough<R extends Model> extends HasThrough<R, Collection<R>> {
  async getResults(): Promise<Collection<R>> {
    return this.get()
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, collect<R>([]))
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    this.matchTo(parents, results, name, true)
  }
}

/** One related model through an intermediate one. */
export class HasOneThrough<R extends Model> extends HasThrough<R, R | null> {
  async getResults(): Promise<R | null> {
    return (await this.first()) ?? null
  }

  initRelation(parents: readonly Model[], name: string): void {
    for (const parent of parents) parent.setRelation(name, null)
  }

  match(parents: readonly Model[], results: readonly R[], name: string): void {
    this.matchTo(parents, results, name, false)
  }
}

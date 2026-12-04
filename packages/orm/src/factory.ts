import { type Collection, collect, Str } from '@amphion/core'
import type { Faker } from '@faker-js/faker'
import { OrmException } from './errors.ts'
import { Model, type ModelClass, type ModelInput } from './model.ts'
import { BelongsTo, MorphTo } from './relations/belongs-to.ts'
import { BelongsToMany } from './relations/belongs-to-many.ts'
import { HasOneOrMany } from './relations/has-one-or-many.ts'

let faker: Faker | undefined

/**
 * Loads Faker the first time a factory runs. It is an optional peer dependency (the app's dev
 * dependency), so apps that import models, and so their factories, never load it in production.
 */
async function loadFaker(): Promise<Faker | undefined> {
  if (faker !== undefined) return faker
  try {
    faker = ((await import('@faker-js/faker')) as { faker: Faker }).faker
  } catch {
    return undefined
  }
  return faker
}

/** Any factory, whatever model it makes. */
// biome-ignore lint/suspicious/noExplicitAny: factories of any model.
export type AnyFactory = Factory<any>

/** Marks a factory that makes several models (after `count()`), so `create()` returns a collection. */
export interface ManyModels {
  readonly __manyModels: true
}

/** A state: attributes, or a function of the attributes defined so far. */
export type FactoryState<M extends Model> =
  | ModelInput<M>
  | ((attributes: Record<string, unknown>) => ModelInput<M>)

/** The position of a model in a sequence. */
export interface SequenceInfo {
  index: number
  count: number
}

/** One entry of `sequence()`: attributes, or a function of the position. */
export type SequenceState<M extends Model> =
  | ModelInput<M>
  | ((sequence: SequenceInfo) => ModelInput<M>)

interface FactoryConfig {
  count: number | undefined
  states: FactoryState<Model>[]
  sequences: SequenceState<Model>[][]
  has: { factory: AnyFactory; relationship: string | undefined }[]
  for: { parent: AnyFactory | Model; relationship: string | undefined }[]
  afterMaking: ((model: Model) => unknown)[]
  afterCreating: ((model: Model) => unknown)[]
}

/**
 * Builds models with fake data, like Laravel's model factories:
 *
 * ```ts
 * // database/factories/PostFactory.ts
 * import { Factory } from '@amphion/orm'
 * import Post from '#app/Models/Post.ts'
 *
 * export default class PostFactory extends Factory<Post> {
 *   model = Post
 *
 *   definition() {
 *     return { title: this.faker.lorem.sentence(), body: this.faker.lorem.paragraphs() }
 *   }
 *
 *   published() {
 *     return this.state({ published_at: new Date() })
 *   }
 * }
 *
 * const posts = await PostFactory.new().count(3).published().for(user).create()
 * ```
 *
 * Every method returns a new factory, so a factory can be shared and extended safely.
 * Attribute values may be other factories (`user_id: UserFactory.new()`), which are created
 * first and replaced by their key.
 */
export abstract class Factory<M extends Model> {
  /** The model class the factory makes. */
  abstract model: ModelClass<M>

  /** The default attributes. */
  abstract definition(): ModelInput<M> | Promise<ModelInput<M>>

  /**
   * Faker, for fake data in `definition()`: `this.faker.person.fullName()`, like Laravel's
   * `$this->faker`. It needs `@faker-js/faker` installed (new apps have it).
   */
  get faker(): Faker {
    if (faker === undefined) {
      throw new OrmException('this.faker needs the @faker-js/faker package.', {
        help: 'Install it with: npm install -D @faker-js/faker',
      })
    }
    return faker
  }

  #config: FactoryConfig = {
    count: undefined,
    states: [],
    sequences: [],
    has: [],
    for: [],
    afterMaking: [],
    afterCreating: [],
  }

  /** A new factory: `PostFactory.new()`. */
  static new<F extends AnyFactory>(this: new () => F, attributes?: Record<string, unknown>): F {
    const factory = new this()
    return attributes === undefined ? factory : (factory.state(attributes as never) as F)
  }

  #copy(change: (config: FactoryConfig) => void): this {
    const Ctor = this.constructor as new () => this
    const copy = new Ctor()
    copy.#config = {
      count: this.#config.count,
      states: [...this.#config.states],
      sequences: [...this.#config.sequences],
      has: [...this.#config.has],
      for: [...this.#config.for],
      afterMaking: [...this.#config.afterMaking],
      afterCreating: [...this.#config.afterCreating],
    }
    change(copy.#config)
    return copy
  }

  /** Makes `count` models: `create()` then returns a collection. */
  count(count: number): this & ManyModels {
    return this.#copy((config) => {
      config.count = count
    }) as this & ManyModels
  }

  /** Overrides attributes: `state({ is_admin: true })`. */
  state(state: FactoryState<M>): this {
    return this.#copy((config) => {
      config.states.push(state as FactoryState<Model>)
    })
  }

  /** Gives each model the next state in turn: `sequence({ role: 'admin' }, { role: 'user' })`. */
  sequence(...states: SequenceState<M>[]): this {
    return this.#copy((config) => {
      config.sequences.push(states as SequenceState<Model>[])
    })
  }

  /**
   * Creates related models after each model: `has(PostFactory.new().count(3))`. The relation
   * defaults to the related model's plural name (`posts`).
   */
  has(factory: AnyFactory, relationship?: string): this {
    return this.#copy((config) => {
      config.has.push({ factory, relationship })
    })
  }

  /**
   * Sets the parent of a belongsTo relation: `for(user)` or `for(UserFactory.new())`. The
   * relation defaults to the parent model's name (`user`).
   */
  for(parent: AnyFactory | Model, relationship?: string): this {
    return this.#copy((config) => {
      config.for.push({ parent, relationship })
    })
  }

  /** Runs after each model is made. */
  afterMaking(callback: (model: M) => unknown): this {
    return this.#copy((config) => {
      config.afterMaking.push(callback as (model: Model) => unknown)
    })
  }

  /** Runs after each model is created. */
  afterCreating(callback: (model: M) => unknown): this {
    return this.#copy((config) => {
      config.afterCreating.push(callback as (model: Model) => unknown)
    })
  }

  // Attributes -----------------------------------------------------------------------------

  /** The attributes of the model at `index`: definition, states and sequences, resolved. */
  async raw(attributes: ModelInput<M> = {}, index = 0): Promise<Record<string, unknown>> {
    await loadFaker()
    let values: Record<string, unknown> = {
      ...((await this.definition()) as Record<string, unknown>),
    }
    for (const state of this.#config.states) {
      values = { ...values, ...(typeof state === 'function' ? state(values) : state) }
    }
    const count = this.#config.count ?? 1
    for (const states of this.#config.sequences) {
      if (states.length === 0) continue
      const state = states[index % states.length] as SequenceState<Model>
      values = { ...values, ...(typeof state === 'function' ? state({ index, count }) : state) }
    }
    values = { ...values, ...(attributes as Record<string, unknown>) }
    for (const [key, value] of Object.entries(values)) {
      if (value instanceof Factory) {
        values[key] = ((await (value as AnyFactory).create()) as Model).getKey()
      } else if (typeof value === 'function') {
        values[key] = (value as (attributes: Record<string, unknown>) => unknown)(values)
      }
    }
    return values
  }

  /** The parents of the `for()` relations, created once per make() / create() call. */
  async #owners(): Promise<{ owner: Model; relationship: string | undefined }[]> {
    const owners: { owner: Model; relationship: string | undefined }[] = []
    for (const { parent, relationship } of this.#config.for) {
      owners.push({
        owner: parent instanceof Model ? parent : ((await parent.create()) as Model),
        relationship,
      })
    }
    return owners
  }

  async #makeOne(
    attributes: ModelInput<M>,
    index: number,
    owners: readonly { owner: Model; relationship: string | undefined }[],
  ): Promise<M> {
    const model = new this.model()
    model.forceFill((await this.raw(attributes, index)) as ModelInput<Model>)
    for (const { owner, relationship } of owners) {
      const name = relationship ?? Str.camel(owner.constructor.name)
      const relation = model.related(name as never) as unknown
      if (relation instanceof BelongsTo || relation instanceof MorphTo)
        relation.associate(owner as never)
      else {
        throw new OrmException(
          `for() needs a belongsTo or morphTo relation, and [${name}] is neither.`,
        )
      }
    }
    for (const callback of this.#config.afterMaking) await callback(model)
    return model
  }

  /** Makes the model(s) without saving them. */
  async make<F extends Factory<M>>(
    this: F,
    attributes: ModelInput<M> = {},
  ): Promise<F extends ManyModels ? Collection<M> : M> {
    const self = this as Factory<M>
    const count = self.#config.count
    const owners = await self.#owners()
    if (count === undefined) return (await self.#makeOne(attributes, 0, owners)) as never
    const models: M[] = []
    for (let index = 0; index < count; index++) {
      models.push(await self.#makeOne(attributes, index, owners))
    }
    return collect(models) as never
  }

  /** Makes and saves the model(s), then creates the `has()` relations. */
  async create<F extends Factory<M>>(
    this: F,
    attributes: ModelInput<M> = {},
  ): Promise<F extends ManyModels ? Collection<M> : M> {
    const self = this as Factory<M>
    const count = self.#config.count ?? 1
    const owners = await self.#owners()
    const models: M[] = []
    for (let index = 0; index < count; index++) {
      const model = await self.#makeOne(attributes, index, owners)
      await model.save()
      await self.#createChildren(model)
      for (const callback of self.#config.afterCreating) await callback(model)
      models.push(model)
    }
    return (self.#config.count === undefined ? models[0] : collect(models)) as never
  }

  /** Creates several models, from a count or a list of attribute sets. */
  async createMany(records: number | readonly ModelInput<M>[] = 1): Promise<Collection<M>> {
    const list = typeof records === 'number' ? Array.from({ length: records }, () => ({})) : records
    const models: M[] = []
    for (const record of list) {
      const single = this.#copy((config) => {
        config.count = undefined
      })
      models.push((await single.create(record as ModelInput<M>)) as M)
    }
    return collect(models)
  }

  async #createChildren(parent: Model): Promise<void> {
    for (const { factory, relationship } of this.#config.has) {
      const name = relationship ?? Str.camel(Str.plural(factory.model.name))
      const relation = parent.related(name as never) as unknown
      if (relation instanceof HasOneOrMany) {
        // Created through their own factory, so their has() relations are created too.
        await factory.state(relation.foreignAttributes() as never).create()
      } else if (relation instanceof BelongsToMany) {
        const children = await factory.create()
        await relation.attach(
          children instanceof Model ? [children] : (children as Collection<Model>).all(),
        )
      } else {
        throw new OrmException(
          `has() needs a hasOne, hasMany or belongsToMany relation, and [${name}] is none.`,
        )
      }
    }
  }
}

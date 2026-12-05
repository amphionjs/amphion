import './temporal.ts'
import { inspect } from 'node:util'
import { Application, type Collection, collect, Str } from '@amphion/core'
import {
  type Connection,
  type CursorPaginator,
  databaseManager,
  type LengthAwarePaginator,
  type Paginator,
} from '@amphion/database'
import { type EagerConstraint, ModelQueryBuilder } from './builder.ts'
import {
  type Cast,
  type Casts,
  castForAssignment,
  castFromDatabase,
  castToDatabase,
  comparable,
  hasher,
} from './casts.ts'
import {
  LazyLoadingViolationException,
  MassAssignmentException,
  OrmException,
  RelationNotFoundException,
} from './errors.ts'
import type { ManyModels } from './factory.ts'
import type { Relation } from './relations/relation.ts'
import { freshTimestamp } from './temporal.ts'

// Types ------------------------------------------------------------------------------------------

/** A model class: `typeof Post`. */
// biome-ignore lint/suspicious/noExplicitAny: constructors of any model subclass.
export type ModelClass<M extends Model = Model> = typeof Model & (new (...args: any[]) => M)

/** The names of a model's own data properties: its `declare`d attributes and accessors. */
export type AttributeKeys<M> = {
  [K in Exclude<keyof M, keyof Model>]: M[K] extends (...args: never[]) => unknown ? never : K
}[Exclude<keyof M, keyof Model>] &
  string

/** A model's attributes, from its `declare`d fields. */
export type ModelAttributes<M> = { [K in AttributeKeys<M>]: M[K] }

/**
 * What `create()`, `fill()` and `update()` accept: the model's attributes (with autocompletion),
 * or any record, such as validated request data. Mass assignment rules decide what is kept.
 */
export type ModelInput<M> = Partial<ModelAttributes<M>> | Readonly<Record<string, unknown>>

/** The names of a model's relation methods. */
export type RelationNames<M> = {
  // biome-ignore lint/suspicious/noExplicitAny: any relation type.
  [K in keyof M]-?: M[K] extends () => Relation<any, any> ? K : never
}[keyof M] &
  string

/** What a loaded relation holds: a model or null, or a collection of models. */
export type RelationResult<M, K extends keyof M> =
  // biome-ignore lint/suspicious/noExplicitAny: any relation type.
  M[K] extends () => Relation<any, infer R> ? R : never

/** The local scopes of a model class, as builder methods: `static scopes = { active: (q) => ... }`. */
export type ScopeMethods<C> = C extends { scopes: infer S }
  ? {
      [K in keyof S]: S[K] extends (query: never, ...args: infer A) => unknown
        ? (...args: A) => QueryFor<C>
        : never
    }
  : unknown

/** The query builder of a model class, with its local scopes. */
export type QueryFor<C> = ModelQueryBuilder<
  // biome-ignore lint/suspicious/noExplicitAny: constructors of any model subclass.
  C extends new (...args: any[]) => infer M ? (M extends Model ? M : never) : never
> &
  ScopeMethods<C>

/** The factory a model class returns from its static `newFactory()`. */
export type FactoryOf<C> = C extends { newFactory(): infer F } ? F : never

/** The model events, as in Laravel. Listeners of the `-ing` events may return `false` to cancel. */
export type ModelEvent =
  | 'retrieved'
  | 'creating'
  | 'created'
  | 'updating'
  | 'updated'
  | 'saving'
  | 'saved'
  | 'deleting'
  | 'deleted'
  | 'restoring'
  | 'restored'
  | 'forceDeleting'
  | 'forceDeleted'
  | 'replicating'

/** A model event listener. Returning `false` from an `-ing` event cancels the operation. */
export type ModelListener<M extends Model = Model> = (model: M) => unknown

/** An observer: a class with a method per event (`created(post)`, `deleting(post)`...). */
export type ObserverClass = new (
  ...args: never[]
) => Partial<Record<ModelEvent, (model: never) => unknown>>

/** A global scope: adds constraints to every query of the model. */
export type GlobalScope = (query: ModelQueryBuilder<Model>) => void

// Model configuration ----------------------------------------------------------------------------

/** The static settings a model may declare. None needs `override`. */
export interface ModelStatics {
  table?: string
  primaryKey?: string
  keyType?: 'int' | 'string'
  incrementing?: boolean
  timestamps?: boolean
  connection?: string
  fillable?: readonly string[]
  guarded?: readonly string[]
  hidden?: readonly string[]
  visible?: readonly string[]
  appends?: readonly string[]
  casts?: Casts
  attributes?: Readonly<Record<string, unknown>>
  perPage?: number
  softDeletes?: boolean
  CREATED_AT?: string | null
  UPDATED_AT?: string | null
  DELETED_AT?: string
  scopes?: Readonly<Record<string, (query: never, ...args: never[]) => unknown>>
  morphClass?: string
  booted?(): void
}

/** The resolved settings of a model class. */
export interface ModelMeta {
  readonly name: string
  readonly table: string
  readonly primaryKey: string
  readonly keyType: 'int' | 'string'
  readonly incrementing: boolean
  readonly timestamps: boolean
  readonly createdAt: string | null
  readonly updatedAt: string | null
  readonly deletedAt: string
  readonly softDeletes: boolean
  readonly connection: string | undefined
  readonly fillable: readonly string[]
  readonly guarded: readonly string[]
  readonly hidden: readonly string[]
  readonly visible: readonly string[]
  readonly appends: readonly string[]
  readonly casts: Readonly<Record<string, Cast>>
  readonly defaults: Readonly<Record<string, unknown>>
  readonly perPage: number
  readonly scopes: Readonly<Record<string, (query: never, ...args: never[]) => unknown>>
  readonly morphClass: string
  readonly events: Map<ModelEvent, ModelListener[]>
  readonly globalScopes: Map<string, GlobalScope>
}

const metas = new WeakMap<object, ModelMeta>()
const booting = new WeakSet<object>()
/** Every model class seen so far, by name and morph alias: morphTo() and implicit binding look them up. */
const registry = new Map<string, ModelClass>()

/** `BlogPost` → `blog_posts`: the last word pluralised, then snake case. */
function tableName(className: string): string {
  const words = className.match(/[A-Z]?[a-z0-9]+|[A-Z]+(?![a-z])/g) ?? [className]
  const last = words.pop() ?? className
  return Str.snake([...words, Str.plural(last)].join(''))
}

/** The resolved settings of a model class. The model's static `booted()` runs on first use. */
export function modelMeta(Class: ModelClass): ModelMeta {
  let meta = metas.get(Class)
  if (meta !== undefined) return meta
  const statics = Class as unknown as ModelStatics
  const timestamps = statics.timestamps !== false
  const createdAt = statics.CREATED_AT === undefined ? 'created_at' : statics.CREATED_AT
  const updatedAt = statics.UPDATED_AT === undefined ? 'updated_at' : statics.UPDATED_AT
  const deletedAt = statics.DELETED_AT ?? 'deleted_at'
  const softDeletes = statics.softDeletes === true
  const primaryKey = statics.primaryKey ?? 'id'
  const incrementing = statics.incrementing !== false
  const keyType = statics.keyType ?? (incrementing ? 'int' : 'string')
  const casts: Record<string, Cast> = {}
  if (incrementing && keyType === 'int') casts[primaryKey] = 'int'
  if (timestamps) {
    if (createdAt) casts[createdAt] = 'datetime'
    if (updatedAt) casts[updatedAt] = 'datetime'
  }
  if (softDeletes) casts[deletedAt] = 'datetime'
  Object.assign(casts, statics.casts ?? {})

  meta = {
    name: Class.name,
    table: statics.table ?? tableName(Class.name),
    primaryKey,
    keyType,
    incrementing,
    timestamps,
    createdAt: timestamps ? createdAt : null,
    updatedAt: timestamps ? updatedAt : null,
    deletedAt,
    softDeletes,
    connection: statics.connection,
    fillable: statics.fillable ?? [],
    guarded: statics.guarded ?? ['*'],
    hidden: statics.hidden ?? [],
    visible: statics.visible ?? [],
    appends: statics.appends ?? [],
    casts,
    defaults: statics.attributes ?? {},
    perPage: statics.perPage ?? 15,
    scopes: statics.scopes ?? {},
    morphClass: statics.morphClass ?? Class.name,
    events: new Map(),
    globalScopes: new Map(),
  }
  metas.set(Class, meta)
  registry.set(Class.name, Class)
  registry.set(meta.morphClass, Class)
  if (meta.softDeletes) {
    meta.globalScopes.set('softDeletes', (query) => {
      query.whereNull(query.qualifyColumn(meta?.deletedAt ?? 'deleted_at'))
    })
  }
  if (Object.hasOwn(Class, 'booted') && !booting.has(Class)) {
    booting.add(Class)
    statics.booted?.call(Class)
  }
  return meta
}

/** A model class by its name or morph alias, if it has been used (or registered). */
export function findModelClass(name: string): ModelClass | undefined {
  return registry.get(name) ?? morphMap.get(name)
}

const morphMap = new Map<string, ModelClass>()

/**
 * Names stored in `*_type` columns of polymorphic relations, like Laravel's
 * `Relation::enforceMorphMap()`. Without one, the class name is stored.
 */
export function morphMapping(map: Readonly<Record<string, ModelClass>>): void {
  for (const [alias, Class] of Object.entries(map)) {
    morphMap.set(alias, Class)
    ;(Class as unknown as ModelStatics).morphClass = alias
    // Keep the cached settings (with their listeners and global scopes); change only the alias.
    const meta = metas.get(Class)
    if (meta !== undefined) metas.set(Class, { ...meta, morphClass: alias })
    registry.set(alias, Class)
  }
}

/** The alias stored for a class in `*_type` columns. */
export function morphClassOf(Class: ModelClass): string {
  for (const [alias, mapped] of morphMap) if (mapped === Class) return alias
  return modelMeta(Class).morphClass
}

// Global switches -------------------------------------------------------------------------------

const switches = {
  unguarded: false,
  preventSilentlyDiscarding: false,
  eventsMuted: 0,
}

// The proxy that makes attributes properties ---------------------------------------------------

/** Every method and accessor name on a class's prototype chain, cached per class. */
const prototypeKeys = new WeakMap<object, ReadonlySet<string | symbol>>()

function keysOf(target: Model): ReadonlySet<string | symbol> {
  const Class = target.constructor
  let keys = prototypeKeys.get(Class)
  if (keys === undefined) {
    const found = new Set<string | symbol>()
    let proto: object | null = Object.getPrototypeOf(target) as object | null
    while (proto !== null) {
      for (const key of Reflect.ownKeys(proto)) found.add(key)
      proto = Object.getPrototypeOf(proto) as object | null
    }
    keys = found
    prototypeKeys.set(Class, keys)
  }
  return keys
}

/** True for the model's own fields and its class's methods and accessors (not attributes). */
function isMember(target: Model, key: string | symbol): boolean {
  return typeof key === 'symbol' || Object.hasOwn(target, key) || keysOf(target).has(key)
}

const handler: ProxyHandler<Model> = {
  get(target, key, receiver) {
    if (typeof key !== 'symbol' && Object.hasOwn(target, key)) return (target as never)[key]
    if (isMember(target, key)) return Reflect.get(target, key, receiver)
    return target.getAttribute(key as string)
  },
  set(target, key, value, receiver) {
    // Own fields are written directly; accessors (mutators) run with the proxy as `this`.
    if (typeof key !== 'symbol' && Object.hasOwn(target, key)) {
      ;(target as unknown as Record<string, unknown>)[key] = value
      return true
    }
    if (isMember(target, key)) return Reflect.set(target, key, value, receiver)
    target.setAttribute(key as string, value)
    return true
  },
  has(target, key) {
    return key in target || (typeof key === 'string' && key in target.$attributes)
  },
  deleteProperty(target, key) {
    if (!isMember(target, key)) {
      delete target.$attributes[key as string]
      return true
    }
    return Reflect.deleteProperty(target, key)
  },
  defineProperty(target, key, descriptor) {
    // A class field without `declare` (`title!: string`) would shadow the attribute with
    // `undefined`. Ignore such fields, so the attribute stays reachable.
    if (!isMember(target, key) && 'value' in descriptor && descriptor.value === undefined) {
      return true
    }
    return Reflect.defineProperty(target, key, descriptor)
  },
}

// The model ------------------------------------------------------------------------------------

/**
 * Base class of models, like Laravel's Eloquent `Model`:
 *
 * ```ts
 * // app/Models/Post.ts
 * import { Model, belongsTo, hasMany } from '@amphion/orm'
 *
 * export default class Post extends Model {
 *   static fillable = ['title', 'body', 'published_at']
 *   static casts = { published_at: 'datetime' } as const
 *
 *   declare id: number
 *   declare title: string
 *   declare published_at: Temporal.Instant | null
 *
 *   author() {
 *     return belongsTo(this, User, 'user_id')
 *   }
 * }
 *
 * const posts = await Post.where('votes', '>', 100).with('author').get()
 * ```
 *
 * Attributes are declared with `declare`, so no class field hides them (AGENTS.md rule 7).
 * Settings are static fields: `table`, `primaryKey`, `fillable`, `guarded`, `hidden`,
 * `visible`, `appends`, `casts`, `attributes` (defaults), `timestamps`, `softDeletes`,
 * `connection`, `perPage` and `scopes` (see {@link ModelStatics}). None needs `override`.
 */
export class Model {
  /** True once the model is stored in the database. */
  exists = false
  /** True when the last `save()` inserted the model. */
  wasRecentlyCreated = false
  /** @internal The current attributes, as the model holds them (after casts). */
  $attributes: Record<string, unknown> = {}
  /** @internal The attributes as they were last loaded or saved. */
  $original: Record<string, unknown> = {}
  /** @internal The attributes changed by the last save. */
  $changes: Record<string, unknown> = {}
  /** @internal Loaded relations, by name. */
  $relations: Record<string, unknown> = {}
  /** @internal Per-instance `makeVisible()` / `makeHidden()` changes. */
  $visibility: { hidden?: string[]; visible?: string[]; appends?: string[] } = {}

  constructor(attributes: ModelInput<Model> = {}) {
    const meta = modelMeta(this.constructor as ModelClass)
    for (const [key, value] of Object.entries(meta.defaults)) {
      this.$attributes[key] = this.$castIn(key, value)
    }
    this.$original = { ...this.$attributes }
    const proxy = new Proxy(this, handler)
    for (const _key in attributes) {
      proxy.fill(attributes as Record<string, unknown>)
      break
    }
    // biome-ignore lint/correctness/noConstructorReturn: the proxy is what makes attributes properties.
    return proxy
  }

  // Settings -------------------------------------------------------------------------------

  /** The resolved settings of this model's class. */
  get $meta(): ModelMeta {
    return modelMeta(this.constructor as ModelClass)
  }

  /** The table name. */
  getTable(): string {
    return this.$meta.table
  }

  /** The primary key's column. */
  getKeyName(): string {
    return this.$meta.primaryKey
  }

  /** The primary key's value. */
  getKey(): unknown {
    return this.$attributes[this.$meta.primaryKey]
  }

  /** The column other tables use to point at this model: `post_id`. */
  getForeignKey(): string {
    return `${Str.snake(this.constructor.name)}_${this.$meta.primaryKey}`
  }

  /** `posts.title`. */
  qualifyColumn(column: string): string {
    return column.includes('.') ? column : `${this.$meta.table}.${column}`
  }

  /** The connection's name, or undefined for the default one. */
  getConnectionName(): string | undefined {
    return this.$meta.connection
  }

  /** The connection the model uses. */
  getConnection(): Connection {
    return databaseManager().connection(this.$meta.connection)
  }

  /** The name stored in `*_type` columns of polymorphic relations. */
  getMorphClass(): string {
    return morphClassOf(this.constructor as ModelClass)
  }

  /** The column route model binding looks the model up by. Override for `slug` and such. */
  getRouteKeyName(): string {
    return this.getKeyName()
  }

  /** The value of the route key. */
  getRouteKey(): unknown {
    return this.$attributes[this.getRouteKeyName()]
  }

  // Attributes ------------------------------------------------------------------------------

  $castOf(key: string): Cast | undefined {
    return this.$meta.casts[key]
  }

  $castIn(key: string, value: unknown): unknown {
    const cast = this.$castOf(key)
    return cast === undefined ? value : castForAssignment(cast, value)
  }

  /** An attribute's value (`post.title` reads it too). */
  getAttribute<V = unknown>(key: string): V {
    return this.$attributes[key] as V
  }

  /** Sets an attribute, applying its cast (`post.title = 'x'` does the same). */
  setAttribute(key: string, value: unknown): this {
    this.$attributes[key] = this.$castIn(key, value)
    return this
  }

  /** The attributes, as the model holds them. */
  getAttributes(): Record<string, unknown> {
    return { ...this.$attributes }
  }

  /** Replaces the attributes without casts, mutators or mass assignment rules. */
  setRawAttributes(attributes: Record<string, unknown>, sync = false): this {
    this.$attributes = { ...attributes }
    if (sync) this.syncOriginal()
    return this
  }

  /** @internal Fills the model from a database row: casts each column. */
  hydrateFromDatabase(row: Record<string, unknown>): this {
    const casts = this.$meta.casts
    const attributes: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(row)) {
      const cast = casts[key]
      attributes[key] = cast === undefined ? value : castFromDatabase(cast, value, key, row)
    }
    this.$attributes = attributes
    this.exists = true
    this.syncOriginal()
    return this
  }

  /** True when the attribute may be mass assigned. */
  isFillable(key: string): boolean {
    if (switches.unguarded) return true
    const { fillable } = this.$meta
    if (fillable.includes(key)) return true
    if (this.isGuarded(key)) return false
    return fillable.length === 0 && !key.includes('.') && !key.startsWith('_')
  }

  /** True when the attribute may not be mass assigned. */
  isGuarded(key: string): boolean {
    if (switches.unguarded) return false
    const { guarded, fillable } = this.$meta
    if (guarded.length === 0) return false
    return guarded.includes('*') ? !fillable.includes(key) : guarded.includes(key)
  }

  /** True when every attribute is guarded: no `fillable` list and `guarded = ['*']`. */
  totallyGuarded(): boolean {
    const { guarded, fillable } = this.$meta
    return (
      !switches.unguarded && fillable.length === 0 && guarded.length === 1 && guarded[0] === '*'
    )
  }

  /**
   * Mass assigns attributes, like Laravel's `fill()`: only `fillable` ones are kept. With every
   * attribute guarded, any key fails with `E_MASS_ASSIGNMENT`.
   */
  fill(attributes: ModelInput<this>): this {
    const entries = Object.entries(attributes as Record<string, unknown>)
    const totallyGuarded = this.totallyGuarded()
    for (const [key, value] of entries) {
      if (this.isFillable(key)) {
        this.$assign(key, value)
      } else if (totallyGuarded || switches.preventSilentlyDiscarding) {
        throw new MassAssignmentException(
          `Add [${key}] to the fillable property to allow mass assignment on [${this.constructor.name}].`,
        )
      }
    }
    return this
  }

  /** Assigns attributes without mass assignment protection. */
  forceFill(attributes: ModelInput<this>): this {
    for (const [key, value] of Object.entries(attributes as Record<string, unknown>)) {
      this.$assign(key, value)
    }
    return this
  }

  /** Assigns through a setter on the class when there is one (a mutator), else the attribute. */
  $assign(key: string, value: unknown): void {
    if (key in this) {
      const descriptor = findDescriptor(this, key)
      if (descriptor?.set) {
        descriptor.set.call(this, value)
        return
      }
    }
    this.setAttribute(key, value)
  }

  // Dirty tracking ---------------------------------------------------------------------------

  $changed(key: string, a: Record<string, unknown>, b: Record<string, unknown>): boolean {
    if (!(key in b)) return true
    const cast = this.$castOf(key)
    return comparable(cast, a[key], key) !== comparable(cast, b[key], key)
  }

  /** The attributes changed since the model was loaded or saved. */
  getDirty(): Record<string, unknown> {
    const dirty: Record<string, unknown> = {}
    for (const key of Object.keys(this.$attributes)) {
      if (this.$changed(key, this.$attributes, this.$original)) dirty[key] = this.$attributes[key]
    }
    return dirty
  }

  /** True when any attribute (or one of `keys`) changed since loading or saving. */
  isDirty(...keys: (string | readonly string[])[]): boolean {
    const dirty = Object.keys(this.getDirty())
    const wanted = keys.flat()
    return wanted.length === 0 ? dirty.length > 0 : wanted.some((key) => dirty.includes(key))
  }

  /** The opposite of {@link isDirty}. */
  isClean(...keys: (string | readonly string[])[]): boolean {
    return !this.isDirty(...keys)
  }

  /** True when the last save changed any attribute (or one of `keys`). */
  wasChanged(...keys: (string | readonly string[])[]): boolean {
    const changed = Object.keys(this.$changes)
    const wanted = keys.flat()
    return wanted.length === 0 ? changed.length > 0 : wanted.some((key) => changed.includes(key))
  }

  /** The attributes the last save changed. */
  getChanges(): Record<string, unknown> {
    return { ...this.$changes }
  }

  /** The value of an attribute (or all of them) as last loaded or saved. */
  getOriginal(): Record<string, unknown>
  getOriginal<V = unknown>(key: string): V
  getOriginal(key?: string): unknown {
    return key === undefined ? { ...this.$original } : this.$original[key]
  }

  /** Marks the current attributes as the original ones. */
  syncOriginal(): this {
    const original: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(this.$attributes)) original[key] = snapshot(value)
    this.$original = original
    return this
  }

  /** Marks one attribute's current value as its original one, like Laravel's. */
  syncOriginalAttribute(key: string): this {
    this.$original = { ...this.$original, [key]: snapshot(this.$attributes[key]) }
    return this
  }

  /** @internal */
  syncChanges(): this {
    this.$changes = this.getDirty()
    return this
  }

  // Events ----------------------------------------------------------------------------------

  /** @internal Fires an event; false when a listener cancelled it. */
  async fireModelEvent(event: ModelEvent): Promise<boolean> {
    if (switches.eventsMuted > 0) return true
    const listeners = this.$meta.events.get(event)
    if (listeners === undefined) return true
    for (const listener of listeners) {
      if ((await listener(this)) === false && event.endsWith('ing')) return false
    }
    return true
  }

  // Saving ----------------------------------------------------------------------------------

  $dirtyForDatabase(dirty: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(dirty)) {
      out[key] = castToDatabase(this.$castOf(key), value, key, this.$attributes)
    }
    return out
  }

  /** Sets `updated_at` (and `created_at` on a new model) to now, unless set by hand. */
  updateTimestamps(): void {
    const { updatedAt, createdAt } = this.$meta
    const now = freshTimestamp()
    if (updatedAt && !this.isDirty(updatedAt)) this.setAttribute(updatedAt, now)
    if (!this.exists && createdAt && !this.isDirty(createdAt)) this.setAttribute(createdAt, now)
  }

  /** A query on this model's primary key, for updates and deletes. */
  protected keyQuery(): ModelQueryBuilder<Model> {
    const query = (
      this.constructor as ModelClass
    ).queryWithoutScopes() as unknown as ModelQueryBuilder<Model>
    const key = this.$original[this.$meta.primaryKey] ?? this.getKey()
    return query.where(this.qualifyColumn(this.$meta.primaryKey), key)
  }

  /**
   * Inserts or updates the model, firing `saving`, `creating`/`updating`, then
   * `created`/`updated` and `saved`. Returns false when a listener cancelled it.
   */
  async save(): Promise<boolean> {
    if (!(await this.fireModelEvent('saving'))) return false
    let saved: boolean
    if (this.exists) {
      saved = this.isDirty() ? await this.$performUpdate() : true
    } else {
      saved = await this.$performInsert()
    }
    if (saved) {
      await this.fireModelEvent('saved')
      this.syncOriginal()
    }
    return saved
  }

  /** Saves without firing events. */
  async saveQuietly(): Promise<boolean> {
    return Model.withoutEvents(() => this.save())
  }

  /** Saves, or throws when a listener cancelled it. */
  async saveOrFail(): Promise<true> {
    if (!(await this.save()))
      throw new OrmException(`Saving [${this.constructor.name}] was cancelled.`)
    return true
  }

  async $performInsert(): Promise<boolean> {
    if (!(await this.fireModelEvent('creating'))) return false
    if (this.$meta.timestamps) this.updateTimestamps()
    await this.$hashAttributes()
    const values = this.$dirtyForDatabase(this.$attributes)
    const query = (this.constructor as ModelClass<this>).queryWithoutScopes()
    const { primaryKey, incrementing } = this.$meta
    if (incrementing && (this.getKey() === undefined || this.getKey() === null)) {
      delete values[primaryKey]
      const id = await query.insertGetId(values, primaryKey)
      this.setAttribute(primaryKey, id)
    } else {
      await query.insert(values)
    }
    this.exists = true
    this.wasRecentlyCreated = true
    this.$changes = {}
    await this.fireModelEvent('created')
    return true
  }

  async $performUpdate(): Promise<boolean> {
    if (!(await this.fireModelEvent('updating'))) return false
    if (this.$meta.timestamps) this.updateTimestamps()
    await this.$hashAttributes()
    const dirty = this.getDirty()
    if (Object.keys(dirty).length > 0) {
      await this.keyQuery().toBase().update(this.$dirtyForDatabase(dirty))
      this.syncChanges()
      await this.fireModelEvent('updated')
    }
    return true
  }

  /**
   * @internal Hashes the changed attributes with the `hashed` cast before they are stored.
   * Laravel hashes on assignment; hashing is async in Node, so it happens here, after the
   * `creating` / `updating` listeners. A value that is already a hash is kept when it uses the
   * configured algorithm (Laravel's `verifyConfiguration`), and refused otherwise.
   */
  async $hashAttributes(): Promise<void> {
    for (const [key, cast] of Object.entries(this.$meta.casts)) {
      if (cast !== 'hashed' || !this.isDirty(key)) continue
      const value = this.$attributes[key]
      if (value === null || value === undefined) continue
      const hash = hasher()
      const plain = String(value)
      if (hash.isHashed(plain)) {
        const algorithm = hash.info(plain).algorithm
        if (algorithm !== hash.getDefaultDriver()) {
          throw new OrmException(
            `The value of [${this.constructor.name}.${key}] is a ${algorithm} hash, but the app hashes with ${hash.getDefaultDriver()}.`,
            { help: 'Assign the plain value, or hash it with Hash.make().' },
          )
        }
        continue
      }
      this.$attributes[key] = await hash.make(plain)
    }
  }

  /** Fills and saves: `await post.update({ title: 'New' })`. */
  async update(attributes: ModelInput<this> = {}): Promise<boolean> {
    if (!this.exists) return false
    return this.fill(attributes).save()
  }

  /** Updates without firing events. */
  async updateQuietly(attributes: ModelInput<this> = {}): Promise<boolean> {
    return Model.withoutEvents(() => this.update(attributes))
  }

  /** Saves the model and every loaded relation. */
  async push(): Promise<boolean> {
    if (!(await this.save())) return false
    for (const value of Object.values(this.$relations)) {
      const models = isCollectionLike(value) ? value.all() : value instanceof Model ? [value] : []
      for (const model of models) if (!(await (model as Model).push())) return false
    }
    return true
  }

  /** Adds to a column in the database and on the model, and saves `extra` along. */
  async increment(column: string, amount = 1, extra: ModelInput<this> = {}): Promise<number> {
    return this.$incrementOrDecrement(column, amount, extra)
  }

  /** Subtracts from a column. */
  async decrement(column: string, amount = 1, extra: ModelInput<this> = {}): Promise<number> {
    return this.$incrementOrDecrement(column, -amount, extra)
  }

  async $incrementOrDecrement(
    column: string,
    amount: number,
    extra: ModelInput<this>,
  ): Promise<number> {
    if (!this.exists) return 0
    this.forceFill(extra)
    if (!(await this.fireModelEvent('updating'))) return 0
    if (this.$meta.timestamps) this.updateTimestamps()
    await this.$hashAttributes()
    const values = this.$dirtyForDatabase(this.getDirty())
    const affected = await this.keyQuery().toBase().increment(column, amount, values)
    this.setAttribute(column, Number(this.getAttribute(column) ?? 0) + amount)
    this.syncChanges()
    this.syncOriginal()
    await this.fireModelEvent('updated')
    return affected
  }

  /** Updates `updated_at` to now. */
  async touch(): Promise<boolean> {
    if (!this.$meta.timestamps || !this.$meta.updatedAt) return false
    this.updateTimestamps()
    return this.save()
  }

  // Deleting ---------------------------------------------------------------------------------

  /**
   * Deletes the model, firing `deleting` and `deleted`. With `static softDeletes = true` it sets
   * `deleted_at` instead. Returns false when nothing happened.
   */
  async delete(): Promise<boolean> {
    if (!this.exists) return false
    if (!(await this.fireModelEvent('deleting'))) return false
    if (this.$meta.softDeletes) {
      await this.$runSoftDelete()
    } else {
      await this.keyQuery().toBase().delete()
      this.exists = false
    }
    await this.fireModelEvent('deleted')
    return true
  }

  /** Deletes without firing events. */
  async deleteQuietly(): Promise<boolean> {
    return Model.withoutEvents(() => this.delete())
  }

  async $runSoftDelete(): Promise<void> {
    const { deletedAt, timestamps, updatedAt } = this.$meta
    const now = freshTimestamp()
    this.setAttribute(deletedAt, now)
    const columns: Record<string, unknown> = { [deletedAt]: now }
    if (timestamps && updatedAt) {
      this.setAttribute(updatedAt, now)
      columns[updatedAt] = now
    }
    await this.keyQuery().toBase().update(this.$dirtyForDatabase(columns))
    this.syncOriginal()
  }

  /** Deletes a soft-deleting model for real. */
  async forceDelete(): Promise<boolean> {
    if (!this.$meta.softDeletes) return this.delete()
    if (!(await this.fireModelEvent('forceDeleting'))) return false
    await this.keyQuery().toBase().delete()
    this.exists = false
    await this.fireModelEvent('forceDeleted')
    return true
  }

  /** Restores a soft-deleted model. */
  async restore(): Promise<boolean> {
    this.$requireSoftDeletes('restore')
    if (!(await this.fireModelEvent('restoring'))) return false
    this.setAttribute(this.$meta.deletedAt, null)
    this.exists = true
    const saved = await this.save()
    await this.fireModelEvent('restored')
    return saved
  }

  /** True when a soft-deleting model is deleted. */
  trashed(): boolean {
    this.$requireSoftDeletes('trashed')
    const value = this.$attributes[this.$meta.deletedAt]
    return value !== null && value !== undefined
  }

  $requireSoftDeletes(method: string): void {
    if (!this.$meta.softDeletes) {
      throw new OrmException(
        `${method}() needs soft deletes: add static softDeletes = true to [${this.constructor.name}].`,
      )
    }
  }

  // Reloading and copying -------------------------------------------------------------------

  /** A fresh copy of the model from the database (with the given relations loaded). */
  async fresh(...relations: string[]): Promise<this | undefined> {
    if (!this.exists) return undefined
    // The write connection, as Laravel does: a replica may not have the row yet.
    const query = (this.constructor as ModelClass<this>).queryWithoutScopes().useWriteConnection()
    if (relations.length > 0) query.with(...relations)
    return (await query.where(this.qualifyColumn(this.getKeyName()), this.getKey()).first()) as
      | this
      | undefined
  }

  /** Reloads the attributes, and the loaded relations, from the database. */
  async refresh(): Promise<this> {
    if (!this.exists) return this
    const fresh = await (this.constructor as ModelClass<this>)
      .queryWithoutScopes()
      .useWriteConnection()
      .where(this.qualifyColumn(this.getKeyName()), this.getKey())
      .firstOrFail()
    this.$attributes = { ...fresh.$attributes }
    this.syncOriginal()
    const loaded = Object.keys(this.$relations).filter((name) => name !== 'pivot')
    if (loaded.length > 0) await this.load(...loaded)
    return this
  }

  /** A new, unsaved copy without the primary key and timestamps. */
  replicate(except: readonly string[] = []): this {
    const { primaryKey, createdAt, updatedAt } = this.$meta
    const skip = new Set([primaryKey, createdAt, updatedAt, ...except])
    const Class = this.constructor as new () => this
    const copy = new Class()
    for (const [key, value] of Object.entries(this.$attributes)) {
      if (!skip.has(key)) copy.$attributes[key] = snapshot(value)
    }
    copy.$relations = { ...this.$relations }
    return copy
  }

  /** True when both are the same database row. */
  is(model: Model | null | undefined): boolean {
    return (
      model !== null &&
      model !== undefined &&
      model.getKey() === this.getKey() &&
      model.getTable() === this.getTable() &&
      model.getConnectionName() === this.getConnectionName()
    )
  }

  isNot(model: Model | null | undefined): boolean {
    return !this.is(model)
  }

  // Relations --------------------------------------------------------------------------------

  /**
   * A relation by its method's name: `user.related('posts').create(data)` is
   * `user.posts().create(data)`.
   */
  related<K extends RelationNames<this>>(name: K): this[K] extends () => infer R ? R : never {
    const method = (this as unknown as Record<string, unknown>)[name]
    if (typeof method !== 'function') {
      throw new RelationNotFoundException(
        `Call to undefined relationship [${name}] on model [${this.constructor.name}].`,
      )
    }
    const relation = method.call(this) as unknown
    if (!isRelation(relation)) {
      throw new RelationNotFoundException(
        `[${this.constructor.name}].${name}() does not return a relation.`,
      )
    }
    return relation as this[K] extends () => infer R ? R : never
  }

  /**
   * A loaded relation: `post.getRelation('author')`. Node cannot load a relation on property
   * access, as Laravel does, so reading one that was never loaded is `E_LAZY_LOADING`. Load it
   * with `with()`, `load()` or `loadMissing()` first.
   */
  getRelation<K extends RelationNames<this>>(name: K): RelationResult<this, K> {
    if (!(name in this.$relations)) {
      throw new LazyLoadingViolationException(
        `Attempted to read the unloaded relation [${name}] on model [${this.constructor.name}].`,
      )
    }
    return this.$relations[name] as RelationResult<this, K>
  }

  /** Sets a loaded relation by hand. */
  setRelation(name: string, value: unknown): this {
    this.$relations[name] = value
    return this
  }

  /** Forgets a loaded relation. */
  unsetRelation(name: string): this {
    delete this.$relations[name]
    return this
  }

  /** True when the relation is loaded. */
  relationLoaded(name: string): boolean {
    return name in this.$relations
  }

  /** Every loaded relation. */
  getRelations(): Record<string, unknown> {
    return { ...this.$relations }
  }

  /** The pivot row of a model loaded through a many-to-many relation. */
  get pivot(): Record<string, unknown> | undefined {
    return this.$relations.pivot as Record<string, unknown> | undefined
  }

  /** Loads relations: `await post.load('comments', 'author.profile')`. */
  async load(...relations: (string | Record<string, EagerConstraint>)[]): Promise<this> {
    const query = (this.constructor as ModelClass<this>).query()
    query.with(...(relations as string[]))
    await query.eagerLoadRelations([this])
    return this
  }

  /** Loads the relations that are not loaded yet. */
  async loadMissing(...relations: string[]): Promise<this> {
    const missing = relations.filter((name) => !this.relationLoaded(name.split('.')[0] as string))
    return missing.length === 0 ? this : this.load(...missing)
  }

  /** Loads relation counts as `{relation}_count` attributes. */
  async loadCount(...relations: string[]): Promise<this> {
    const Class = this.constructor as ModelClass<this>
    const row = await Class.queryWithoutScopes()
      .withCount(...relations)
      .where(this.qualifyColumn(this.getKeyName()), this.getKey())
      .toBase()
      .first()
    for (const name of relations) {
      const column = `${Str.snake(name)}_count`
      this.$attributes[column] = Number(row?.[column] ?? 0)
      this.$original[column] = this.$attributes[column]
    }
    return this
  }

  // Serialization ---------------------------------------------------------------------------

  /** Shows hidden attributes in this model's JSON. */
  makeVisible(...attributes: (string | readonly string[])[]): this {
    const names = attributes.flat()
    const hidden = (this.$visibility.hidden ?? [...this.$meta.hidden]).filter(
      (name) => !names.includes(name),
    )
    this.$visibility.hidden = hidden
    if (this.$visibility.visible ?? this.$meta.visible.length > 0) {
      this.$visibility.visible = [...(this.$visibility.visible ?? this.$meta.visible), ...names]
    }
    return this
  }

  /** Hides attributes from this model's JSON. */
  makeHidden(...attributes: (string | readonly string[])[]): this {
    this.$visibility.hidden = [
      ...(this.$visibility.hidden ?? this.$meta.hidden),
      ...attributes.flat(),
    ]
    return this
  }

  /** Adds accessors (getters) to this model's JSON. */
  append(...attributes: (string | readonly string[])[]): this {
    this.$visibility.appends = [
      ...(this.$visibility.appends ?? this.$meta.appends),
      ...attributes.flat(),
    ]
    return this
  }

  $visibleKeys(keys: readonly string[]): string[] {
    const hidden = this.$visibility.hidden ?? this.$meta.hidden
    const visible = this.$visibility.visible ?? this.$meta.visible
    return keys.filter(
      (key) => !hidden.includes(key) && (visible.length === 0 || visible.includes(key)),
    )
  }

  /** The attributes for JSON: `hidden` left out, `visible` respected, `appends` added. */
  attributesToArray(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const key of this.$visibleKeys(Object.keys(this.$attributes)))
      out[key] = this.$attributes[key]
    for (const key of this.$visibleKeys(this.$visibility.appends ?? this.$meta.appends)) {
      out[key] = Reflect.get(this, key)
    }
    return out
  }

  /** The loaded relations for JSON, with snake_case names as in Laravel. */
  relationsToArray(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const name of Object.keys(this.$relations)) {
      const key = Str.snake(name)
      if (this.$visibleKeys([key, name]).length < 2) continue
      out[key] = this.$relations[name] ?? null
    }
    return out
  }

  /** The model as a plain object (Laravel's `toArray()`). */
  toArray(): Record<string, unknown> {
    return JSON.parse(JSON.stringify(this)) as Record<string, unknown>
  }

  /** What `JSON.stringify` and HTTP responses use. */
  toJSON(): Record<string, unknown> {
    return { ...this.attributesToArray(), ...this.relationsToArray() }
  }

  // Static query helpers --------------------------------------------------------------------

  /** A query builder for the model, with its global and local scopes. */
  static query<C extends typeof Model>(this: C): QueryFor<C> {
    return new ModelQueryBuilder(this as unknown as ModelClass) as unknown as QueryFor<C>
  }

  /** A query builder without global scopes (soft deletes included). */
  static queryWithoutScopes<C extends typeof Model>(this: C): QueryFor<C> {
    return (
      this.query() as unknown as ModelQueryBuilder<Model>
    ).withoutGlobalScopes() as unknown as QueryFor<C>
  }

  /** Every model. */
  static all<C extends typeof Model>(this: C): Promise<Collection<InstanceType<C>>> {
    return this.query().get() as Promise<Collection<InstanceType<C>>>
  }

  /** `Post.where(...)`: see {@link ModelQueryBuilder.where}. */
  static where<C extends typeof Model>(
    this: C,
    ...args:
      | [callback: (query: QueryFor<C>) => void]
      | [values: Record<string, unknown>]
      | [column: string, value: unknown]
      | [column: string, operator: string, value: unknown]
  ): QueryFor<C> {
    return (this.query().where as (...a: unknown[]) => QueryFor<C>)(...args)
  }

  static whereIn<C extends typeof Model>(
    this: C,
    column: string,
    values: readonly unknown[],
  ): QueryFor<C> {
    return this.query().whereIn(column, values) as QueryFor<C>
  }

  static whereNull<C extends typeof Model>(this: C, column: string): QueryFor<C> {
    return this.query().whereNull(column) as QueryFor<C>
  }

  static whereNotNull<C extends typeof Model>(this: C, column: string): QueryFor<C> {
    return this.query().whereNotNull(column) as QueryFor<C>
  }

  static orderBy<C extends typeof Model>(
    this: C,
    column: string,
    direction: 'asc' | 'desc' = 'asc',
  ): QueryFor<C> {
    return this.query().orderBy(column, direction) as QueryFor<C>
  }

  static latest<C extends typeof Model>(this: C, column?: string): QueryFor<C> {
    return this.query().latest(column) as QueryFor<C>
  }

  static oldest<C extends typeof Model>(this: C, column?: string): QueryFor<C> {
    return this.query().oldest(column) as QueryFor<C>
  }

  static select<C extends typeof Model>(this: C, ...columns: string[]): QueryFor<C> {
    return this.query().select(...columns) as QueryFor<C>
  }

  static limit<C extends typeof Model>(this: C, count: number): QueryFor<C> {
    return this.query().limit(count) as QueryFor<C>
  }

  /** Eager loads relations: `Post.with('author', 'comments.user').get()`. */
  static with<C extends typeof Model>(
    this: C,
    ...relations: (string | readonly string[] | Record<string, EagerConstraint>)[]
  ): QueryFor<C> {
    return this.query().with(...relations) as QueryFor<C>
  }

  static withCount<C extends typeof Model>(
    this: C,
    ...relations: (string | Record<string, EagerConstraint>)[]
  ): QueryFor<C> {
    return this.query().withCount(...relations) as QueryFor<C>
  }

  static has<C extends typeof Model>(
    this: C,
    relation: string,
    operator?: string,
    count?: number,
  ): QueryFor<C> {
    return this.query().has(relation, operator, count) as QueryFor<C>
  }

  static whereHas<C extends typeof Model>(
    this: C,
    relation: string,
    callback?: EagerConstraint,
    operator?: string,
    count?: number,
  ): QueryFor<C> {
    return this.query().whereHas(relation, callback, operator, count) as QueryFor<C>
  }

  static doesntHave<C extends typeof Model>(this: C, relation: string): QueryFor<C> {
    return this.query().doesntHave(relation) as QueryFor<C>
  }

  /** Soft-deleting models: includes deleted ones. */
  static withTrashed<C extends typeof Model>(this: C): QueryFor<C> {
    return this.query().withTrashed() as QueryFor<C>
  }

  /** Soft-deleting models: only deleted ones. */
  static onlyTrashed<C extends typeof Model>(this: C): QueryFor<C> {
    return this.query().onlyTrashed() as QueryFor<C>
  }

  /** The model with this primary key, or undefined. */
  static find<C extends typeof Model>(this: C, id: unknown): Promise<InstanceType<C> | undefined> {
    return this.query().find(id) as Promise<InstanceType<C> | undefined>
  }

  /** The model with this primary key, or `E_MODEL_NOT_FOUND` (a 404 in HTTP). */
  static findOrFail<C extends typeof Model>(this: C, id: unknown): Promise<InstanceType<C>> {
    return this.query().findOrFail(id) as Promise<InstanceType<C>>
  }

  /** The models with these primary keys. */
  static findMany<C extends typeof Model>(
    this: C,
    ids: readonly unknown[],
  ): Promise<Collection<InstanceType<C>>> {
    return this.query().findMany(ids) as Promise<Collection<InstanceType<C>>>
  }

  static first<C extends typeof Model>(this: C): Promise<InstanceType<C> | undefined> {
    return this.query().first() as Promise<InstanceType<C> | undefined>
  }

  static firstOrFail<C extends typeof Model>(this: C): Promise<InstanceType<C>> {
    return this.query().firstOrFail() as Promise<InstanceType<C>>
  }

  /** The first model where `column` equals `value`. */
  static firstWhere<C extends typeof Model>(
    this: C,
    column: string,
    value: unknown,
  ): Promise<InstanceType<C> | undefined> {
    return this.query().where(column, value).first() as Promise<InstanceType<C> | undefined>
  }

  /** The first model matching `attributes`, or a new unsaved one with `attributes` + `values`. */
  static firstOrNew<C extends typeof Model>(
    this: C,
    attributes: ModelInput<InstanceType<C>>,
    values: ModelInput<InstanceType<C>> = {},
  ): Promise<InstanceType<C>> {
    return this.query().firstOrNew(attributes, values) as Promise<InstanceType<C>>
  }

  /** The first model matching `attributes`, or a new saved one with `attributes` + `values`. */
  static firstOrCreate<C extends typeof Model>(
    this: C,
    attributes: ModelInput<InstanceType<C>>,
    values: ModelInput<InstanceType<C>> = {},
  ): Promise<InstanceType<C>> {
    return this.query().firstOrCreate(attributes, values) as Promise<InstanceType<C>>
  }

  /** Updates the model matching `attributes` with `values`, or creates it. */
  static updateOrCreate<C extends typeof Model>(
    this: C,
    attributes: ModelInput<InstanceType<C>>,
    values: ModelInput<InstanceType<C>> = {},
  ): Promise<InstanceType<C>> {
    return this.query().updateOrCreate(attributes, values) as Promise<InstanceType<C>>
  }

  /** Creates and saves a model: mass assignment rules apply. */
  static create<C extends typeof Model>(
    this: C,
    attributes: ModelInput<InstanceType<C>> = {},
  ): Promise<InstanceType<C>> {
    return this.query().create(attributes) as Promise<InstanceType<C>>
  }

  /** Creates and saves a model without mass assignment protection. */
  static forceCreate<C extends typeof Model>(
    this: C,
    attributes: ModelInput<InstanceType<C>> = {},
  ): Promise<InstanceType<C>> {
    return this.query().forceCreate(attributes) as Promise<InstanceType<C>>
  }

  /** Deletes models by primary key, firing their events. Returns how many were deleted. */
  static async destroy<C extends typeof Model>(
    this: C,
    ...ids: (unknown | readonly unknown[])[]
  ): Promise<number> {
    const keys = ids.flat()
    if (keys.length === 0) return 0
    const models = await this.query().findMany(keys)
    let count = 0
    for (const model of models) if (await model.delete()) count++
    return count
  }

  static count<C extends typeof Model>(this: C, column?: string): Promise<number> {
    return this.query().count(column)
  }

  static paginate<C extends typeof Model>(
    this: C,
    perPage?: number,
    options?: { pageName?: string; page?: number },
  ): Promise<LengthAwarePaginator<InstanceType<C>>> {
    return this.query().paginate(perPage, options) as Promise<LengthAwarePaginator<InstanceType<C>>>
  }

  static simplePaginate<C extends typeof Model>(
    this: C,
    perPage?: number,
    options?: { pageName?: string; page?: number },
  ): Promise<Paginator<InstanceType<C>>> {
    return this.query().simplePaginate(perPage, options) as Promise<Paginator<InstanceType<C>>>
  }

  static cursorPaginate<C extends typeof Model>(
    this: C,
    perPage?: number,
    options?: { cursor?: string | null },
  ): Promise<CursorPaginator<InstanceType<C>>> {
    return this.query()
      .orderBy(modelMeta(this as unknown as ModelClass).primaryKey)
      .cursorPaginate(perPage, options) as Promise<CursorPaginator<InstanceType<C>>>
  }

  /**
   * The model's factory, from its static `newFactory()`, like Laravel's `HasFactory`:
   *
   * ```ts
   * static newFactory() {
   *   return PostFactory.new()
   * }
   *
   * await Post.factory().count(3).create()
   * ```
   */
  static factory<C extends typeof Model>(this: C): FactoryOf<C>
  static factory<C extends typeof Model>(this: C, count: number): FactoryOf<C> & ManyModels
  static factory<C extends typeof Model>(this: C, count?: number): FactoryOf<C> {
    const newFactory = (this as unknown as { newFactory?: () => { count(n: number): unknown } })
      .newFactory
    if (typeof newFactory !== 'function') {
      throw new OrmException(`[${this.name}] has no factory.`, {
        help: `Add static newFactory() { return ${this.name}Factory.new() } to the model.`,
      })
    }
    const factory = newFactory.call(this)
    return (count === undefined ? factory : factory.count(count)) as FactoryOf<C>
  }

  /** A model from a database row, as the query builder makes them. */
  static newFromBuilder<C extends typeof Model>(
    this: C,
    row: Record<string, unknown>,
  ): InstanceType<C> {
    const model = new (this as unknown as new () => Model)()
    return model.hydrateFromDatabase(row) as InstanceType<C>
  }

  /** Turns rows into models. */
  static hydrate<C extends typeof Model>(
    this: C,
    rows: readonly Record<string, unknown>[],
  ): Collection<InstanceType<C>> {
    return collect(rows.map((row) => this.newFromBuilder(row)))
  }

  // Route model binding -----------------------------------------------------------------

  /**
   * Finds the model for a route parameter, like Laravel's `resolveRouteBinding()`: by
   * `getRouteKeyName()`, or by `field` for `{post:slug}`. Undefined gives a 404.
   */
  static resolveRouteBinding<C extends typeof Model>(
    this: C,
    value: string,
    field?: string,
  ): Promise<InstanceType<C> | undefined> {
    const column = field ?? new (this as unknown as new () => Model)().getRouteKeyName()
    return this.query().where(column, value).first() as Promise<InstanceType<C> | undefined>
  }

  // Events and scopes ---------------------------------------------------------------------

  /** Registers a listener for an event of this model class. */
  static on<C extends typeof Model>(
    this: C,
    event: ModelEvent,
    listener: ModelListener<InstanceType<C>>,
  ): void {
    const events = modelMeta(this as unknown as ModelClass).events
    const list = events.get(event) ?? []
    list.push(listener as ModelListener)
    events.set(event, list)
  }

  static retrieved<C extends typeof Model>(
    this: C,
    listener: ModelListener<InstanceType<C>>,
  ): void {
    this.on('retrieved', listener)
  }

  static creating<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('creating', listener)
  }

  static created<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('created', listener)
  }

  static updating<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('updating', listener)
  }

  static updated<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('updated', listener)
  }

  static saving<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('saving', listener)
  }

  static saved<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('saved', listener)
  }

  static deleting<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('deleting', listener)
  }

  static deleted<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('deleted', listener)
  }

  static restoring<C extends typeof Model>(
    this: C,
    listener: ModelListener<InstanceType<C>>,
  ): void {
    this.on('restoring', listener)
  }

  static restored<C extends typeof Model>(this: C, listener: ModelListener<InstanceType<C>>): void {
    this.on('restored', listener)
  }

  /**
   * Registers an observer: a class with a method per event. It is built through the container
   * when the app has one, so `static inject` works.
   */
  static observe(this: typeof Model, observer: ObserverClass | ObserverClass[]): void {
    const observers = Array.isArray(observer) ? observer : [observer]
    const events: ModelEvent[] = [
      'retrieved',
      'creating',
      'created',
      'updating',
      'updated',
      'saving',
      'saved',
      'deleting',
      'deleted',
      'restoring',
      'restored',
      'forceDeleting',
      'forceDeleted',
      'replicating',
    ]
    for (const Observer of observers) {
      let instance: Record<string, unknown> | undefined
      const resolveObserver = (): Record<string, unknown> => {
        if (instance === undefined) {
          const app = Application.getInstance()
          instance = (app ? app.make(Observer) : new (Observer as new () => object)()) as Record<
            string,
            unknown
          >
        }
        return instance
      }
      for (const event of events) {
        if (typeof Observer.prototype[event] !== 'function') continue
        this.on(event, (model) => {
          const target = resolveObserver()
          return (target[event] as (model: Model) => unknown).call(target, model)
        })
      }
    }
  }

  /** Removes every event listener of this class (for tests). */
  static flushEventListeners(this: typeof Model): void {
    modelMeta(this as unknown as ModelClass).events.clear()
  }

  /** Runs `callback` with model events turned off. */
  static async withoutEvents<T>(callback: () => T | Promise<T>): Promise<T> {
    switches.eventsMuted++
    try {
      return await callback()
    } finally {
      switches.eventsMuted--
    }
  }

  /** Adds a global scope: `static booted() { this.addGlobalScope('active', (q) => q.where('active', true)) }`. */
  static addGlobalScope(this: typeof Model, name: string, scope: (query: never) => void): void {
    modelMeta(this as unknown as ModelClass).globalScopes.set(name, scope as GlobalScope)
  }

  // Global switches -----------------------------------------------------------------------

  /** Turns mass assignment protection off for every model (for seeders), or back on. */
  static unguard(state = true): void {
    switches.unguarded = state
  }

  /** Turns mass assignment protection back on. */
  static reguard(): void {
    switches.unguarded = false
  }

  /** Runs `callback` without mass assignment protection. */
  static async unguarded<T>(callback: () => T | Promise<T>): Promise<T> {
    const previous = switches.unguarded
    switches.unguarded = true
    try {
      return await callback()
    } finally {
      switches.unguarded = previous
    }
  }

  /** True while mass assignment protection is off. */
  static isUnguarded(): boolean {
    return switches.unguarded
  }

  /**
   * Makes `fill()` throw `E_MASS_ASSIGNMENT` for attributes it would silently discard, like
   * Laravel's `preventSilentlyDiscardingAttributes()`. Turn it on in development.
   */
  static preventSilentlyDiscardingAttributes(value = true): void {
    switches.preventSilentlyDiscarding = value
  }
}

// How console.log() and the REPL show a model: its attributes and loaded relations.
Object.defineProperty(Model.prototype, inspect.custom, {
  value(this: Model): unknown {
    const shown = { ...this.$attributes, ...this.$relations }
    Object.defineProperty(shown, 'constructor', { value: this.constructor, enumerable: false })
    return shown
  },
})

/** Finds a property descriptor along the prototype chain (for setters, the mutators). */
function findDescriptor(object: object, key: string): PropertyDescriptor | undefined {
  let current: object | null = Object.getPrototypeOf(object) as object | null
  while (current !== null && current !== Object.prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key)
    if (descriptor) return descriptor
    current = Object.getPrototypeOf(current) as object | null
  }
  return undefined
}

/** A copy of a mutable value (JSON objects, arrays), so changes inside them show as dirty. */
function snapshot(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return JSON.parse(JSON.stringify(value)) as unknown
  if (Object.getPrototypeOf(value) === Object.prototype)
    return JSON.parse(JSON.stringify(value)) as unknown
  if (isCollectionLike(value)) return collect(JSON.parse(JSON.stringify(value.all())) as unknown[])
  return value
}

function isCollectionLike(value: unknown): value is Collection<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { all?: unknown }).all === 'function' &&
    typeof (value as { pluck?: unknown }).pluck === 'function'
  )
}

/** True for a relation object. */
export function isRelation(value: unknown): value is Relation<Model, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { addEagerConstraints?: unknown }).addEagerConstraints === 'function' &&
    typeof (value as { match?: unknown }).match === 'function'
  )
}

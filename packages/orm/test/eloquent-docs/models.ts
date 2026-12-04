// The models of the Laravel documentation (12.x: eloquent, eloquent-relationships,
// eloquent-mutators, eloquent-serialization, eloquent-factories), translated to Amphion.
import { Schema } from '@amphion/database'
import {
  type BelongsTo,
  type BelongsToMany,
  belongsTo,
  belongsToMany,
  type Casts,
  type HasMany,
  type HasManyThrough,
  type HasOne,
  type HasOneThrough,
  hasMany,
  hasManyThrough,
  hasOne,
  hasOneThrough,
  Model,
  type ModelQueryBuilder,
  type MorphMany,
  type MorphOne,
  type MorphTo,
  morphMany,
  morphOne,
  morphTo,
} from '../../src/index.ts'

// eloquent.md --------------------------------------------------------------------------------

export class Destination extends Model {
  static fillable: string[] = ['name']
  declare id: number
  declare name: string
}

export class Flight extends Model {
  static fillable: string[] = [
    'name',
    'destination_id',
    'arrived_at',
    'active',
    'price',
    'departure',
    'destination',
    'delayed',
    'options',
  ]
  static softDeletes = true
  static casts: Casts = {
    active: 'boolean',
    arrived_at: 'datetime',
    delayed: 'boolean',
    options: 'json',
  }
  static scopes: {
    popular: (query: ModelQueryBuilder<Flight>) => ModelQueryBuilder<Flight>
    active: (query: ModelQueryBuilder<Flight>) => ModelQueryBuilder<Flight>
    ofDestination: (
      query: ModelQueryBuilder<Flight>,
      destination: string,
    ) => ModelQueryBuilder<Flight>
  } = {
    popular: (query) => query.where('price', '>', 100),
    active: (query) => query.where('active', true),
    ofDestination: (query, destination) => query.where('destination', destination),
  }

  declare id: number
  declare name: string
  declare destination: string | null
  declare destination_id: number | null
  declare departure: string | null
  declare price: number
  declare active: boolean
  declare delayed: boolean
  declare options: Record<string, unknown> | null
  declare arrived_at: Temporal.Instant | null
  declare deleted_at: Temporal.Instant | null
}

// eloquent-relationships.md ---------------------------------------------------------------

export class Phone extends Model {
  static fillable: string[] = ['number', 'user_id']
  declare id: number
  declare number: string
  declare user_id: number

  user(): BelongsTo<User> {
    return belongsTo(this, User)
  }
}

export class User extends Model {
  static fillable: string[] = [
    'name',
    'email',
    'password',
    'first_name',
    'last_name',
    'is_admin',
    'options',
  ]
  static hidden: string[] = ['password']
  static casts: Casts = { is_admin: 'boolean', options: 'json' }

  declare id: number
  declare name: string
  declare email: string
  declare password: string | null
  declare first_name: string | null
  declare last_name: string | null
  declare is_admin: boolean
  declare options: Record<string, unknown> | null

  phone(): HasOne<Phone> {
    return hasOne(this, Phone)
  }

  posts(): HasMany<Post> {
    return hasMany(this, Post)
  }

  roles(): BelongsToMany<Role> {
    return belongsToMany(this, Role)
  }

  image(): MorphOne<Image> {
    return morphOne(this, Image, 'imageable')
  }

  /** eloquent-mutators.md: an accessor. */
  get full_name(): string {
    return `${this.first_name ?? ''} ${this.last_name ?? ''}`.trim()
  }
}

export class Post extends Model {
  static fillable: string[] = ['title', 'user_id', 'active']
  static casts: Casts = { active: 'boolean' }
  declare id: number
  declare title: string
  declare user_id: number
  declare active: boolean

  comments(): HasMany<Comment> {
    return hasMany(this, Comment)
  }

  user(): BelongsTo<User> {
    return belongsTo(this, User)
  }

  image(): MorphOne<Image> {
    return morphOne(this, Image, 'imageable')
  }

  videoComments(): MorphMany<Image> {
    return morphMany(this, Image, 'imageable')
  }
}

export class Comment extends Model {
  static fillable: string[] = ['message', 'post_id', 'votes']
  declare id: number
  declare message: string
  declare post_id: number
  declare votes: number

  post(): BelongsTo<Post> {
    return belongsTo(this, Post)
  }
}

export class Role extends Model {
  static fillable: string[] = ['name']
  declare id: number
  declare name: string

  users(): BelongsToMany<User> {
    return belongsToMany(this, User).withTimestamps().withPivot('active')
  }
}

export class Image extends Model {
  static fillable: string[] = ['url']
  declare id: number
  declare url: string
  declare imageable_id: number
  declare imageable_type: string

  imageable(): MorphTo {
    return morphTo(this)
  }
}

// has-one-through / has-many-through: Mechanic → Car → Owner, Project → Environment → Deployment.
export class Owner extends Model {
  static fillable: string[] = ['name', 'car_id']
  declare id: number
  declare name: string
}

export class Car extends Model {
  static fillable: string[] = ['model', 'mechanic_id']
  declare id: number
  declare model: string
}

export class Mechanic extends Model {
  static fillable: string[] = ['name']
  declare id: number
  declare name: string

  carOwner(): HasOneThrough<Owner> {
    return hasOneThrough(this, Owner, Car)
  }
}

export class Environment extends Model {
  static fillable: string[] = ['name', 'project_id']
}

export class Deployment extends Model {
  static fillable: string[] = ['commit_hash', 'environment_id']
  declare commit_hash: string
}

export class Project extends Model {
  static fillable: string[] = ['name']
  declare id: number

  deployments(): HasManyThrough<Deployment> {
    return hasManyThrough(this, Deployment, Environment)
  }
}

/** The tables, as the docs' migrations would create them. */
export async function migrate(): Promise<void> {
  const tables = [
    'images',
    'role_user',
    'roles',
    'comments',
    'posts',
    'phones',
    'deployments',
    'environments',
    'projects',
    'owners',
    'cars',
    'mechanics',
    'flights',
    'destinations',
    'users',
  ]
  for (const table of tables) await Schema.dropIfExists(table)
  await Schema.create('users', (table) => {
    table.id()
    table.string('name')
    table.string('email').unique()
    table.string('password').nullable()
    table.string('first_name').nullable()
    table.string('last_name').nullable()
    table.boolean('is_admin').default(false)
    table.json('options').nullable()
    table.timestamps()
  })
  await Schema.create('destinations', (table) => {
    table.id()
    table.string('name')
    table.timestamps()
  })
  await Schema.create('flights', (table) => {
    table.id()
    table.string('name')
    table.string('destination').nullable()
    table.foreignId('destination_id').nullable().constrained()
    table.string('departure').nullable()
    table.integer('price').default(0)
    table.boolean('active').default(true)
    table.boolean('delayed').default(false)
    table.json('options').nullable()
    table.timestamp('arrived_at').nullable()
    table.softDeletes()
    table.timestamps()
    table.unique(['departure', 'destination'])
  })
  await Schema.create('phones', (table) => {
    table.id()
    table.foreignId('user_id').constrained().cascadeOnDelete()
    table.string('number')
    table.timestamps()
  })
  await Schema.create('posts', (table) => {
    table.id()
    table.foreignId('user_id').constrained()
    table.string('title')
    table.boolean('active').default(true)
    table.timestamps()
  })
  await Schema.create('comments', (table) => {
    table.id()
    table.foreignId('post_id').constrained().cascadeOnDelete()
    table.string('message')
    table.integer('votes').default(0)
    table.timestamps()
  })
  await Schema.create('roles', (table) => {
    table.id()
    table.string('name')
    table.timestamps()
  })
  await Schema.create('role_user', (table) => {
    table.foreignId('user_id').constrained()
    table.foreignId('role_id').constrained()
    table.boolean('active').default(true)
    table.timestamps()
  })
  await Schema.create('images', (table) => {
    table.id()
    table.string('url')
    table.morphs('imageable')
    table.timestamps()
  })
  await Schema.create('mechanics', (table) => {
    table.id()
    table.string('name')
    table.timestamps()
  })
  await Schema.create('cars', (table) => {
    table.id()
    table.string('model')
    table.foreignId('mechanic_id').constrained()
    table.timestamps()
  })
  await Schema.create('owners', (table) => {
    table.id()
    table.string('name')
    table.foreignId('car_id').constrained()
    table.timestamps()
  })
  await Schema.create('projects', (table) => {
    table.id()
    table.string('name')
    table.timestamps()
  })
  await Schema.create('environments', (table) => {
    table.id()
    table.string('name')
    table.foreignId('project_id').constrained()
    table.timestamps()
  })
  await Schema.create('deployments', (table) => {
    table.id()
    table.string('commit_hash')
    table.foreignId('environment_id').constrained()
    table.timestamps()
  })
}

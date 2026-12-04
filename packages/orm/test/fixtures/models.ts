import { Schema } from '@amphion/database'
import {
  belongsTo,
  belongsToMany,
  type Casts,
  type CastsAttributes,
  hasMany,
  hasManyThrough,
  hasOne,
  Model,
  type ModelQueryBuilder,
  morphMany,
  morphTo,
} from '../../src/index.ts'

class Cents implements CastsAttributes<number, number> {
  get(value: unknown): number {
    return Number(value) / 100
  }
  set(value: number): number {
    return Math.round(value * 100)
  }
}

export class Country extends Model {
  static fillable: string[] = ['name']
  static timestamps = false
  declare id: number
  declare name: string

  users(): ReturnType<typeof hasMany<typeof User>> {
    return hasMany(this, User)
  }

  posts(): ReturnType<typeof hasManyThrough<typeof Post>> {
    return hasManyThrough(this, Post, User)
  }
}

export class User extends Model {
  static fillable: string[] = [
    'name',
    'email',
    'password',
    'country_id',
    'settings',
    'is_admin',
    'balance',
  ]
  static hidden: string[] = ['password']
  static appends: string[] = ['display_name']
  static casts: Casts = { is_admin: 'boolean', settings: 'json', balance: new Cents() }
  static scopes: {
    admins: (query: ModelQueryBuilder<User>) => ModelQueryBuilder<User>
    named: (query: ModelQueryBuilder<User>, name: string) => ModelQueryBuilder<User>
  } = {
    admins: (query) => query.where('is_admin', true),
    named: (query, name) => query.where('name', name),
  }

  declare id: number
  declare name: string
  declare password: string | null
  declare is_admin: boolean
  declare settings: Record<string, unknown> | null
  declare balance: number
  declare country_id: number | null
  declare created_at: Temporal.Instant | null

  get display_name(): string {
    return `${this.name} <${this.email}>`
  }

  set email(value: string) {
    this.setAttribute('email', value.toLowerCase())
  }

  get email(): string {
    return this.getAttribute('email')
  }

  posts(): ReturnType<typeof hasMany<typeof Post>> {
    return hasMany(this, Post)
  }

  latestPost(): ReturnType<typeof hasOne<typeof Post>> {
    return hasOne(this, Post).latest('id')
  }

  roles(): ReturnType<typeof belongsToMany<typeof Role>> {
    return belongsToMany(this, Role).withPivot('level').withTimestamps()
  }

  country(): ReturnType<typeof belongsTo<typeof Country>> {
    return belongsTo(this, Country)
  }
}

export class Post extends Model {
  static fillable: string[] = ['title', 'body', 'user_id', 'published_at', 'votes']
  static softDeletes = true
  static casts: Casts = { published_at: 'datetime' }
  static scopes: { published: (query: ModelQueryBuilder<Post>) => ModelQueryBuilder<Post> } = {
    published: (query) => query.whereNotNull('published_at'),
  }

  declare id: number
  declare user_id: number
  declare title: string
  declare body: string | null
  declare votes: number
  declare published_at: Temporal.Instant | null
  declare deleted_at: Temporal.Instant | null

  author(): ReturnType<typeof belongsTo<typeof User>> {
    return belongsTo(this, User, 'user_id')
  }

  user(): ReturnType<typeof belongsTo<typeof User>> {
    return belongsTo(this, User)
  }

  comments(): ReturnType<typeof morphMany<typeof Comment>> {
    return morphMany(this, Comment, 'commentable')
  }
}

export class Video extends Model {
  static fillable: string[] = ['title']
  declare id: number
  declare title: string

  comments(): ReturnType<typeof morphMany<typeof Comment>> {
    return morphMany(this, Comment, 'commentable')
  }
}

export class Comment extends Model {
  static fillable: string[] = ['body', 'approved', 'commentable_type', 'commentable_id']
  static casts: Casts = { approved: 'boolean' }
  declare id: number
  declare body: string
  declare approved: boolean
  declare commentable_type: string
  declare commentable_id: number

  commentable(): ReturnType<typeof morphTo<Post | Video>> {
    return morphTo<Post | Video>(this)
  }
}

export class Role extends Model {
  static fillable: string[] = ['name']
  declare id: number
  declare name: string

  users(): ReturnType<typeof belongsToMany<typeof User>> {
    return belongsToMany(this, User)
  }
}

/** Creates the tables of the fixture models, dropping old ones first. */
export async function createSchema(): Promise<void> {
  for (const table of ['comments', 'role_user', 'roles', 'posts', 'videos', 'users', 'countries']) {
    await Schema.dropIfExists(table)
  }
  await Schema.create('countries', (table) => {
    table.id()
    table.string('name')
  })
  await Schema.create('users', (table) => {
    table.id()
    table.foreignId('country_id').nullable().constrained()
    table.string('name')
    table.string('email').unique()
    table.string('password').nullable()
    table.boolean('is_admin').default(false)
    table.json('settings').nullable()
    table.integer('balance').default(0)
    table.timestamps()
  })
  await Schema.create('posts', (table) => {
    table.id()
    table.foreignId('user_id').constrained().cascadeOnDelete()
    table.string('title')
    table.text('body').nullable()
    table.integer('votes').default(0)
    table.timestamp('published_at').nullable()
    table.softDeletes()
    table.timestamps()
  })
  await Schema.create('videos', (table) => {
    table.id()
    table.string('title')
    table.timestamps()
  })
  await Schema.create('comments', (table) => {
    table.id()
    table.morphs('commentable')
    table.string('body')
    table.boolean('approved').default(false)
    table.timestamps()
  })
  await Schema.create('roles', (table) => {
    table.id()
    table.string('name')
    table.timestamps()
  })
  await Schema.create('role_user', (table) => {
    table.foreignId('role_id').constrained().cascadeOnDelete()
    table.foreignId('user_id').constrained().cascadeOnDelete()
    table.integer('level').default(1)
    table.timestamps()
    table.primary(['role_id', 'user_id'])
  })
}

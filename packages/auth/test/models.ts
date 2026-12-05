import { Authenticatable } from '../src/index.ts'

// Test models, in a file of their own: importing them loads no test hooks.

export class User extends Authenticatable {
  static table = 'users'
  static fillable: readonly string[] = ['name', 'email', 'password']
  static casts = { password: 'hashed' } as const
  declare id: number
  declare name: string
  declare email: string
  declare password: string
  declare remember_token: string | null
}

/** Another authenticatable model, to check that tokens cannot cross models. */
export class Admin extends Authenticatable {
  static table = 'admins'
  static fillable: readonly string[] = ['name', 'email', 'password']
  declare id: number
}

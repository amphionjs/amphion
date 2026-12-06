import type { DatabaseManager } from './manager.ts'

/** One lookup of the validator's `unique` or `exists` rule (`PresenceQuery` there). */
export interface PresenceLookup {
  readonly connection?: string | undefined
  readonly table: string
  readonly column: string
  readonly value: unknown
  readonly ignore?: { readonly column: string; readonly value: unknown } | undefined
  readonly where?: Readonly<Record<string, unknown>> | undefined
}

/**
 * Where `@amphion/validator` looks for the presence verifier (`PRESENCE_VERIFIER_KEY` there).
 * A `Symbol.for` key, so this package does not import the validator.
 */
export const PRESENCE_VERIFIER_KEY: unique symbol = Symbol.for('amphion.validation.presence')

/**
 * Counts rows for the validator's `unique` and `exists` rules, like Laravel's
 * `DatabasePresenceVerifier`. Every value goes through parameter bindings.
 */
export class DatabasePresenceVerifier {
  readonly #manager: DatabaseManager

  constructor(manager: DatabaseManager) {
    this.#manager = manager
  }

  /** How many rows match the lookup. */
  async count(lookup: PresenceLookup): Promise<number> {
    const query = this.#manager
      .connection(lookup.connection)
      .table(lookup.table)
      .where(lookup.column, lookup.value)
    if (lookup.ignore !== undefined) query.whereNot(lookup.ignore.column, lookup.ignore.value)
    for (const [column, value] of Object.entries(lookup.where ?? {})) {
      if (value === null) query.whereNull(column)
      else query.where(column, value)
    }
    return query.count()
  }
}

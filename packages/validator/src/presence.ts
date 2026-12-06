import { Application, Exception } from '@amphion/core'
import type { Step } from './schema/base.ts'

/**
 * Counts rows for the `unique` and `exists` rules, like Laravel's `PresenceVerifier`.
 * `@amphion/database` registers one under {@link PRESENCE_VERIFIER_KEY}, so the validator does
 * not depend on the database layer.
 */
export interface PresenceVerifier {
  /** How many rows of `table` have `column` equal to `value`, with the extra conditions. */
  count(query: PresenceQuery): Promise<number>
}

/** One `unique` or `exists` lookup. Values always go through parameter bindings. */
export interface PresenceQuery {
  /** The connection name; the default connection when missing. */
  readonly connection?: string | undefined
  readonly table: string
  readonly column: string
  readonly value: unknown
  /** A row to leave out (`unique` on update): `{ column: 'id', value: 5 }`. */
  readonly ignore?: { readonly column: string; readonly value: unknown } | undefined
  /** Extra `column = value` conditions; `null` means `IS NULL`. */
  readonly where?: Readonly<Record<string, unknown>> | undefined
}

/** The container key of the presence verifier. */
export const PRESENCE_VERIFIER_KEY: unique symbol = Symbol.for('amphion.validation.presence')

/** Options of the `unique` rule, like Laravel's `Rule::unique()`. */
export interface UniqueOptions {
  /** The column; defaults to the field's own name. */
  column?: string
  /** The connection; `'pgsql.users'` as the table works too. */
  connection?: string
  /** A value of the row to ignore, such as the id of the model being updated. */
  ignore?: unknown
  /** The column of `ignore`; `id` by default. */
  ignoreColumn?: string
  /** Extra `column = value` conditions. */
  where?: Record<string, unknown>
}

/** Options of the `exists` rule, like Laravel's `Rule::exists()`. */
export interface ExistsOptions {
  /** The column; defaults to the field's own name. */
  column?: string
  /** The connection; `'pgsql.users'` as the table works too. */
  connection?: string
  /** Extra `column = value` conditions. */
  where?: Record<string, unknown>
}

/** `unique` or `exists` was used without a presence verifier. */
export class PresenceVerifierMissingException extends Exception {
  static override code: string | undefined = 'E_PRESENCE_VERIFIER_MISSING'
  static override help: string | undefined =
    'Add DatabaseServiceProvider from @amphion/database to bootstrap/providers.ts.'

  constructor() {
    super('The unique and exists rules need the database.')
  }
}

function verifier(): PresenceVerifier {
  const app = Application.getInstance()
  if (!app?.bound(PRESENCE_VERIFIER_KEY)) throw new PresenceVerifierMissingException()
  return app.make(PRESENCE_VERIFIER_KEY) as PresenceVerifier
}

function splitTable(table: string, connection?: string): { table: string; connection?: string } {
  if (connection !== undefined || !table.includes('.')) return { table, connection }
  const dot = table.indexOf('.')
  return { connection: table.slice(0, dot), table: table.slice(dot + 1) }
}

/** The step of the `unique` rule. */
export function uniqueStep(table: string, options: UniqueOptions = {}): Step {
  const target = splitTable(table, options.connection)
  return {
    type: 'async',
    rule: 'unique',
    test: async (value: unknown, meta) => {
      const count = await verifier().count({
        ...target,
        column: options.column ?? meta.name,
        value,
        ignore:
          options.ignore === undefined || options.ignore === null
            ? undefined
            : { column: options.ignoreColumn ?? 'id', value: options.ignore },
        where: options.where,
      })
      return count === 0
    },
  }
}

/** The step of the `exists` rule. */
export function existsStep(table: string, options: ExistsOptions = {}): Step {
  const target = splitTable(table, options.connection)
  return {
    type: 'async',
    rule: 'exists',
    test: async (value: unknown, meta) => {
      const count = await verifier().count({
        ...target,
        column: options.column ?? meta.name,
        value,
        where: options.where,
      })
      return count > 0
    },
  }
}

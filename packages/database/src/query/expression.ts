/**
 * A piece of raw SQL, made by `DB.raw()`. It goes into the query as written, so never build it
 * from user input; put values in `bindings` (`?` placeholders) instead:
 *
 * ```ts
 * DB.table('orders').select(DB.raw('sum(price * ?) as total', [1.2]))
 * ```
 */
export class Expression {
  readonly sql: string
  readonly bindings: readonly unknown[]

  constructor(sql: string, bindings: readonly unknown[] = []) {
    this.sql = sql
    this.bindings = bindings
  }

  toString(): string {
    return this.sql
  }
}

/** Raw SQL for a query. Unsafe with user input: use `?` bindings for every value. */
export function raw(sql: string, bindings: readonly unknown[] = []): Expression {
  return new Expression(sql, bindings)
}

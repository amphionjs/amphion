import { inspect } from 'node:util'
import { type Collection, collect } from '@amphion/core'
import type { Knex } from 'knex'
import type { Connection } from '../connection.ts'
import { connectionInternals, type Executor } from '../connection.ts'
import {
  InvalidQueryException,
  MultipleRecordsFoundException,
  RecordNotFoundException,
} from '../errors.ts'
import { Cursor, CursorPaginator } from '../pagination/cursor-paginator.ts'
import { LengthAwarePaginator, Paginator, resolveCurrentPage } from '../pagination/paginator.ts'
import { Expression } from './expression.ts'
import { normalizeValue } from './values.ts'

/** A database row, as the driver returns it. */
export type Row = Record<string, unknown>

/** Any query builder, whatever its result type: for subqueries. */
// biome-ignore lint/suspicious/noExplicitAny: a subquery's result type does not matter.
export type AnyQueryBuilder = QueryBuilder<any>

/** A column name, or raw SQL from `DB.raw()`. */
export type Column = string | Expression

/** Comparison operators the builder accepts. Anything else is `E_INVALID_QUERY`. */
export type Operator =
  | '='
  | '<'
  | '>'
  | '<='
  | '>='
  | '<>'
  | '!='
  | 'like'
  | 'not like'
  | 'ilike'
  | 'not ilike'
  | '&'
  | '|'
  | '^'
  | '<<'
  | '>>'

const OPERATORS: ReadonlySet<string> = new Set<Operator>([
  '=',
  '<',
  '>',
  '<=',
  '>=',
  '<>',
  '!=',
  'like',
  'not like',
  'ilike',
  'not ilike',
  '&',
  '|',
  '^',
  '<<',
  '>>',
])

/** The kinds of clause a builder records, so a copy can leave some out (`count()` drops orders). */
export type ClauseKind =
  | 'from'
  | 'select'
  | 'distinct'
  | 'join'
  | 'where'
  | 'group'
  | 'having'
  | 'order'
  | 'limit'
  | 'offset'
  | 'union'
  | 'lock'

/** One recorded clause of a query. Subclasses (the ORM's builder) read and add them. */
export interface QueryClause {
  readonly kind: ClauseKind
  readonly method: string
  readonly args: readonly unknown[]
}

type Clause = QueryClause

/** A nested where group: `where((q) => ...)`. Compiled into a Knex callback. */
class NestedClauses {
  readonly clauses: readonly Clause[]
  constructor(clauses: readonly Clause[]) {
    this.clauses = clauses
  }
}

/** The `on` conditions of a join with a callback. */
class JoinClauses {
  readonly clauses: readonly Clause[]
  constructor(clauses: readonly Clause[]) {
    this.clauses = clauses
  }
}

/** A subquery with an alias: `select (select ...) as posts_count`. */
class AliasedQuery {
  readonly query: QueryBuilder<Row>
  readonly alias: string
  constructor(query: QueryBuilder<Row>, alias: string) {
    this.query = query
    this.alias = alias
  }
}

function assertOperator(operator: string): string {
  const lower = operator.toLowerCase()
  if (!OPERATORS.has(lower)) {
    throw new InvalidQueryException(`"${operator}" is not a valid comparison operator.`, {
      help: `Use one of: ${[...OPERATORS].join(', ')}.`,
    })
  }
  return lower
}

function assertDirection(direction: string): 'asc' | 'desc' {
  const lower = direction.toLowerCase()
  if (lower !== 'asc' && lower !== 'desc') {
    throw new InvalidQueryException(`Order direction must be "asc" or "desc", not "${direction}".`)
  }
  return lower
}

/** Turns a recorded argument into what Knex expects, for one executor (pool or transaction). */
function compileArg(arg: unknown, exec: Executor): unknown {
  if (arg instanceof Expression) {
    return exec.raw(arg.sql, arg.bindings.map((value) => compileArg(value, exec)) as never)
  }
  if (arg instanceof QueryBuilder) return arg.toKnex(exec)
  if (arg instanceof AliasedQuery) return arg.query.toKnex(exec).as(arg.alias)
  if (arg instanceof NestedClauses) {
    return function (this: Knex.QueryBuilder) {
      applyClauses(this, arg.clauses, exec)
    }
  }
  if (arg instanceof JoinClauses) {
    return function (this: Knex.JoinClause) {
      applyClauses(this, arg.clauses, exec)
    }
  }
  if (Array.isArray(arg)) return arg.map((item) => compileArg(item, exec))
  return normalizeValue(arg)
}

function applyClauses(target: object, clauses: readonly Clause[], exec: Executor): void {
  for (const clause of clauses) {
    const method = Reflect.get(target, clause.method) as (...args: unknown[]) => unknown
    if (typeof method !== 'function') {
      throw new InvalidQueryException(`The query compiler has no "${clause.method}" method.`)
    }
    method.apply(
      target,
      clause.args.map((arg) => compileArg(arg, exec)),
    )
  }
}

/** A value for an insert or update: raw SQL stays raw, objects and arrays become JSON. */
function compileValue(value: unknown, exec: Executor): unknown {
  if (value instanceof Expression) return compileArg(value, exec)
  const normalized = normalizeValue(value)
  if (
    normalized !== null &&
    typeof normalized === 'object' &&
    !ArrayBuffer.isView(normalized) &&
    (Array.isArray(normalized) || Object.getPrototypeOf(normalized) === Object.prototype)
  ) {
    return JSON.stringify(normalized)
  }
  return normalized
}

function compileRow(row: Row, exec: Executor): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(row)) out[key] = compileValue(value, exec)
  return out
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  const parsed = Number(value)
  return Number.isNaN(parsed) ? null : parsed
}

/** A callback that adds where clauses to a nested group. */
export type WhereCallback<Q> = (query: Q) => void

/** Join conditions, built in the callback of `join(table, (join) => ...)`. */
export class JoinClause {
  /** @internal */
  readonly clauses: Clause[] = []

  /** `on users.id = posts.user_id`: compares two columns. */
  on(first: string, operator: string, second?: string): this {
    const [op, column] = second === undefined ? ['=', operator] : [assertOperator(operator), second]
    this.clauses.push({ kind: 'join', method: 'on', args: [first, op, column] })
    return this
  }

  orOn(first: string, operator: string, second?: string): this {
    const [op, column] = second === undefined ? ['=', operator] : [assertOperator(operator), second]
    this.clauses.push({ kind: 'join', method: 'orOn', args: [first, op, column] })
    return this
  }

  /** Compares a column with a value (a binding), like Laravel's `$join->where()`. */
  where(column: string, operator: unknown, value?: unknown): this {
    const [op, bound] =
      value === undefined ? ['=', operator] : [assertOperator(String(operator)), value]
    this.clauses.push({ kind: 'join', method: 'andOnVal', args: [column, op, bound] })
    return this
  }

  orWhere(column: string, operator: unknown, value?: unknown): this {
    const [op, bound] =
      value === undefined ? ['=', operator] : [assertOperator(String(operator)), value]
    this.clauses.push({ kind: 'join', method: 'orOnVal', args: [column, op, bound] })
    return this
  }

  whereNull(column: string): this {
    this.clauses.push({ kind: 'join', method: 'andOnNull', args: [column] })
    return this
  }

  whereNotNull(column: string): this {
    this.clauses.push({ kind: 'join', method: 'andOnNotNull', args: [column] })
    return this
  }

  whereIn(column: string, values: readonly unknown[]): this {
    this.clauses.push({ kind: 'join', method: 'andOnIn', args: [column, [...values]] })
    return this
  }
}

/**
 * Laravel's query builder. Each method adds to the query and returns the builder; methods that
 * run the query return promises.
 *
 * ```ts
 * const users = await DB.table('users')
 *   .where('votes', '>', 100)
 *   .orWhere((query) => query.where('name', 'John').whereNull('deleted_at'))
 *   .orderBy('name')
 *   .get()
 * ```
 *
 * Every value goes into the SQL as a binding. Column and table names are quoted by the
 * compiler. Only `DB.raw()` and the `*Raw` methods insert SQL as written.
 */
export class QueryBuilder<R = Row> {
  /** The connection the query runs on. */
  readonly connection: Connection
  /** @internal */
  protected clauses: Clause[] = []
  /** @internal Run reads on the write connection. */
  protected writeMode = false

  constructor(connection: Connection, table?: string | Expression) {
    this.connection = connection
    if (table !== undefined) this.clauses.push({ kind: 'from', method: 'from', args: [table] })
  }

  // Building blocks for subclasses ---------------------------------------------------------

  /** A new, empty builder of the same kind, for nested where groups. */
  protected newNestedQuery(): this {
    return this.newInstance()
  }

  /** Turns rows into results. The ORM's builder makes models here. */
  protected async hydrate(rows: Row[]): Promise<R[]> {
    return rows as R[]
  }

  /** @internal Adds a clause. */
  protected add(kind: ClauseKind, method: string, args: readonly unknown[]): this {
    this.clauses.push({ kind, method, args })
    return this
  }

  /** True when the query has a clause of the kind (`'order'`, `'limit'`...). */
  protected hasClause(kind: ClauseKind): boolean {
    return this.clauses.some((clause) => clause.kind === kind)
  }

  /** Drops every clause of the given kinds. */
  protected withoutClauses(...kinds: ClauseKind[]): this {
    this.clauses = this.clauses.filter((clause) => !kinds.includes(clause.kind))
    return this
  }

  /** @internal The Knex query for an executor: a pool or a transaction. */
  toKnex(exec: Executor): Knex.QueryBuilder {
    const builder = exec.queryBuilder()
    applyClauses(builder, this.clausesForCompile(), exec)
    return builder
  }

  /**
   * The clauses that compile into SQL. The ORM's builder adds global scopes and relation
   * constraints here, at compile time, so copies of a query never apply them twice.
   */
  protected clausesForCompile(): readonly QueryClause[] {
    return this.clauses
  }

  /** @internal A plain builder on the same connection with these clauses (the ORM's `toBase()`). */
  static fromClauses(connection: Connection, clauses: readonly QueryClause[]): QueryBuilder<Row> {
    const query = new QueryBuilder<Row>(connection)
    query.clauses = [...clauses]
    return query
  }

  /** @internal The recorded clauses, read-only. */
  getClauses(): readonly QueryClause[] {
    return this.clauses
  }

  /** A where clause that puts other where clauses in parentheses: `and (...)` or `or (...)`. */
  protected groupWheres(
    clauses: readonly QueryClause[],
    boolean: 'and' | 'or' = 'and',
  ): QueryClause {
    return {
      kind: 'where',
      method: boolean === 'or' ? 'orWhere' : 'where',
      args: [new NestedClauses(clauses)],
    }
  }

  /** Adds a where clause comparing a subquery with a value: `(select count(*) ...) >= 3`. */
  protected whereSubquery(
    query: AnyQueryBuilder,
    operator: string,
    value: unknown,
    boolean: 'and' | 'or' = 'and',
  ): this {
    // Knex takes a subquery as a raw binding (in parentheses), not as a where column.
    const op = assertOperator(operator)
    return this.add('where', boolean === 'or' ? 'orWhereRaw' : 'whereRaw', [
      new Expression(`? ${op} ?`, [query, value]),
    ])
  }

  /** The table in `from`, when it is a plain name. */
  get tableName(): string | undefined {
    const from = this.clauses.find((clause) => clause.kind === 'from')
    const table = from?.args[0]
    return typeof table === 'string' ? table : undefined
  }

  /**
   * A copy of the query that can be changed without touching this one. Subclasses keep their
   * state in ordinary fields (not `#private` ones), so the copy carries it over.
   */
  clone(): this {
    const copy = this.newInstance()
    Object.assign(copy, this)
    copy.clauses = [...this.clauses]
    return copy
  }

  /** A new builder of the same class on the same connection. Subclasses with other constructor arguments override it. */
  protected newInstance(): this {
    const Ctor = this.constructor as new (connection: Connection) => this
    return new Ctor(this.connection)
  }

  // From and select ------------------------------------------------------------------------

  /** Sets the table: `DB.query().from('users')`. */
  from(table: string | Expression, as?: string): this {
    this.withoutClauses('from')
    return this.add('from', 'from', [as === undefined ? table : `${String(table)} as ${as}`])
  }

  /** The columns to select: `select('id', 'name as title')`. Replaces earlier selects. */
  select(...columns: (Column | readonly Column[])[]): this {
    this.withoutClauses('select')
    return this.addSelect(...columns)
  }

  /** Adds columns to the select. */
  addSelect(...columns: (Column | readonly Column[])[]): this {
    const flat = columns.flat()
    return flat.length === 0 ? this : this.add('select', 'select', flat)
  }

  /** Raw SQL in the select, with bindings. */
  selectRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('select', 'select', [new Expression(sql, bindings)])
  }

  /** A subquery as a column: `selectSub(DB.table('posts').selectRaw('count(*)'), 'posts')`. */
  selectSub(query: AnyQueryBuilder, as: string): this {
    return this.add('select', 'select', [new AliasedQuery(query as QueryBuilder<Row>, as)])
  }

  /** Only distinct rows. */
  distinct(): this {
    return this.add('distinct', 'distinct', [])
  }

  // Where --------------------------------------------------------------------------------

  #where(method: 'where' | 'orWhere' | 'whereNot' | 'orWhereNot', args: readonly unknown[]): this {
    const [first, second, third] = args
    if (typeof first === 'function') {
      const nested = this.newNestedQuery()
      ;(first as WhereCallback<this>)(nested)
      return this.add('where', method, [new NestedClauses(nested.clauses)])
    }
    if (first !== null && typeof first === 'object' && !(first instanceof Expression)) {
      // where({ name: 'John', active: true }): every pair must match, as one group.
      const nested = this.newNestedQuery()
      for (const [column, value] of Object.entries(first)) nested.where(column, value)
      return this.add('where', method, [new NestedClauses(nested.clauses)])
    }
    if (args.length === 2) {
      if (second === null || second === undefined) {
        return this.add(
          'where',
          method.startsWith('or') ? 'orWhereNull' : 'whereNull',
          method.endsWith('Not') ? [] : [first],
        )._fixNotNull(method, first)
      }
      return this.add('where', method, [first, '=', second])
    }
    const operator = assertOperator(String(second))
    if (third === null || third === undefined) {
      if (operator === '=' || operator === '!=' || operator === '<>') {
        const negate = (operator !== '=') !== method.endsWith('Not')
        const isOr = method.startsWith('or')
        return this.add(
          'where',
          negate ? (isOr ? 'orWhereNotNull' : 'whereNotNull') : isOr ? 'orWhereNull' : 'whereNull',
          [first],
        )
      }
    }
    return this.add('where', method, [first, operator, third])
  }

  /** @internal `whereNot(column, null)` reads as "is not null". */
  private _fixNotNull(method: string, column: unknown): this {
    if (!method.endsWith('Not')) return this
    this.clauses.pop()
    return this.add('where', method.startsWith('or') ? 'orWhereNotNull' : 'whereNotNull', [column])
  }

  /**
   * Adds a where clause, in any of Laravel's forms:
   *
   * ```ts
   * .where('votes', 100)               // votes = 100
   * .where('votes', '>=', 100)
   * .where({ name: 'John', active: true })
   * .where((query) => query.where('a', 1).orWhere('b', 2))   // grouped in parentheses
   * ```
   *
   * A `null` value compares with `is null`.
   */
  where(callback: WhereCallback<this>): this
  where(values: Record<string, unknown>): this
  where(column: Column, value: unknown): this
  where(column: Column, operator: string, value: unknown): this
  where(...args: unknown[]): this {
    return this.#where('where', args)
  }

  orWhere(callback: WhereCallback<this>): this
  orWhere(values: Record<string, unknown>): this
  orWhere(column: Column, value: unknown): this
  orWhere(column: Column, operator: string, value: unknown): this
  orWhere(...args: unknown[]): this {
    return this.#where('orWhere', args)
  }

  /** `where not (...)`. */
  whereNot(callback: WhereCallback<this>): this
  whereNot(values: Record<string, unknown>): this
  whereNot(column: Column, value: unknown): this
  whereNot(column: Column, operator: string, value: unknown): this
  whereNot(...args: unknown[]): this {
    return this.#where('whereNot', args)
  }

  orWhereNot(callback: WhereCallback<this>): this
  orWhereNot(values: Record<string, unknown>): this
  orWhereNot(column: Column, value: unknown): this
  orWhereNot(column: Column, operator: string, value: unknown): this
  orWhereNot(...args: unknown[]): this {
    return this.#where('orWhereNot', args)
  }

  /** Raw SQL in the where clause. Put values in `bindings`, never in `sql`. */
  whereRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('where', 'whereRaw', [new Expression(sql, bindings)])
  }

  orWhereRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('where', 'orWhereRaw', [new Expression(sql, bindings)])
  }

  /** `column in (...)`. The values may be a list or a subquery. An empty list matches nothing. */
  whereIn(column: Column, values: readonly unknown[] | AnyQueryBuilder): this {
    return this.add('where', 'whereIn', [column, Array.isArray(values) ? [...values] : values])
  }

  orWhereIn(column: Column, values: readonly unknown[] | AnyQueryBuilder): this {
    return this.add('where', 'orWhereIn', [column, Array.isArray(values) ? [...values] : values])
  }

  whereNotIn(column: Column, values: readonly unknown[] | AnyQueryBuilder): this {
    return this.add('where', 'whereNotIn', [column, Array.isArray(values) ? [...values] : values])
  }

  orWhereNotIn(column: Column, values: readonly unknown[] | AnyQueryBuilder): this {
    return this.add('where', 'orWhereNotIn', [column, Array.isArray(values) ? [...values] : values])
  }

  whereNull(column: Column): this {
    return this.add('where', 'whereNull', [column])
  }

  orWhereNull(column: Column): this {
    return this.add('where', 'orWhereNull', [column])
  }

  whereNotNull(column: Column): this {
    return this.add('where', 'whereNotNull', [column])
  }

  orWhereNotNull(column: Column): this {
    return this.add('where', 'orWhereNotNull', [column])
  }

  /** `column between a and b`. */
  whereBetween(column: Column, range: readonly [unknown, unknown]): this {
    return this.add('where', 'whereBetween', [column, [...range]])
  }

  orWhereBetween(column: Column, range: readonly [unknown, unknown]): this {
    return this.add('where', 'orWhereBetween', [column, [...range]])
  }

  whereNotBetween(column: Column, range: readonly [unknown, unknown]): this {
    return this.add('where', 'whereNotBetween', [column, [...range]])
  }

  orWhereNotBetween(column: Column, range: readonly [unknown, unknown]): this {
    return this.add('where', 'orWhereNotBetween', [column, [...range]])
  }

  /** Compares two columns: `whereColumn('updated_at', '>', 'created_at')`. */
  whereColumn(first: string, operator: string, second?: string): this {
    return this.#whereColumn('whereRaw', first, operator, second)
  }

  orWhereColumn(first: string, operator: string, second?: string): this {
    return this.#whereColumn('orWhereRaw', first, operator, second)
  }

  #whereColumn(method: string, first: string, operator: string, second?: string): this {
    const [op, column] = second === undefined ? ['=', operator] : [assertOperator(operator), second]
    return this.add('where', method, [new Expression(`?? ${op} ??`, [first, column])])
  }

  /** `where exists (subquery)`. */
  whereExists(query: WhereCallback<QueryBuilder<Row>> | AnyQueryBuilder): this {
    return this.#exists('whereExists', query)
  }

  orWhereExists(query: WhereCallback<QueryBuilder<Row>> | AnyQueryBuilder): this {
    return this.#exists('orWhereExists', query)
  }

  whereNotExists(query: WhereCallback<QueryBuilder<Row>> | AnyQueryBuilder): this {
    return this.#exists('whereNotExists', query)
  }

  orWhereNotExists(query: WhereCallback<QueryBuilder<Row>> | AnyQueryBuilder): this {
    return this.#exists('orWhereNotExists', query)
  }

  #exists(method: string, query: WhereCallback<QueryBuilder<Row>> | AnyQueryBuilder): this {
    let sub: AnyQueryBuilder
    if (typeof query === 'function') {
      const built = new QueryBuilder<Row>(this.connection)
      query(built)
      sub = built
    } else {
      sub = query
    }
    return this.add('where', method, [sub])
  }

  /**
   * `column like value`, case-insensitive by default (`ilike` on PostgreSQL), as in Laravel 11.
   * The value is a binding; `%` and `_` in it still act as wildcards.
   */
  whereLike(column: string, value: string, caseSensitive = false): this {
    return this.#like('where', column, value, caseSensitive, false)
  }

  orWhereLike(column: string, value: string, caseSensitive = false): this {
    return this.#like('orWhere', column, value, caseSensitive, false)
  }

  whereNotLike(column: string, value: string, caseSensitive = false): this {
    return this.#like('where', column, value, caseSensitive, true)
  }

  #like(method: string, column: string, value: string, caseSensitive: boolean, not: boolean) {
    const driver = this.connection.driver
    const raw = method === 'orWhere' ? 'orWhereRaw' : 'whereRaw'
    const n = not ? 'not ' : ''
    let sql: string
    if (driver === 'pgsql') sql = caseSensitive ? `?? ${n}like ?` : `?? ${n}ilike ?`
    else if (driver === 'mysql') sql = caseSensitive ? `?? ${n}like binary ?` : `?? ${n}like ?`
    else sql = caseSensitive ? `?? ${n}glob ?` : `?? ${n}like ?`
    const bound =
      driver === 'sqlite' && caseSensitive ? value.replace(/%/g, '*').replace(/_/g, '?') : value
    return this.add('where', raw, [new Expression(sql, [column, bound])])
  }

  #datePart(
    part: 'date' | 'year' | 'month' | 'day' | 'time',
    boolean: 'and' | 'or',
    column: string,
    args: readonly unknown[],
  ): this {
    const [operator, raw] =
      args.length === 1 ? ['=', args[0]] : [assertOperator(String(args[0])), args[1]]
    let value = raw instanceof Date ? normalizeValue(raw) : normalizeValue(raw)
    if (part === 'date' && typeof value === 'string') value = value.slice(0, 10)
    if (part === 'time' && typeof value === 'string' && value.length > 8) value = value.slice(-8)
    const driver = this.connection.driver
    const fn: Record<string, Record<string, string>> = {
      pgsql: {
        date: '??::date',
        year: 'extract(year from ??)',
        month: 'extract(month from ??)',
        day: 'extract(day from ??)',
        time: '??::time',
      },
      mysql: {
        date: 'date(??)',
        year: 'year(??)',
        month: 'month(??)',
        day: 'day(??)',
        time: 'time(??)',
      },
      sqlite: {
        date: "strftime('%Y-%m-%d', ??)",
        year: "cast(strftime('%Y', ??) as integer)",
        month: "cast(strftime('%m', ??) as integer)",
        day: "cast(strftime('%d', ??) as integer)",
        time: "strftime('%H:%M:%S', ??)",
      },
    }
    const expression = fn[driver]?.[part] ?? '??'
    const numeric = part === 'year' || part === 'month' || part === 'day'
    const bound = numeric ? Number(value) : value
    const placeholder = driver === 'sqlite' && !numeric ? 'cast(? as text)' : '?'
    return this.add('where', boolean === 'or' ? 'orWhereRaw' : 'whereRaw', [
      new Expression(`${expression} ${operator} ${placeholder}`, [column, bound]),
    ])
  }

  /** Compares the date part of a column: `whereDate('created_at', '2026-12-04')`. */
  whereDate(column: string, value: unknown): this
  whereDate(column: string, operator: string, value: unknown): this
  whereDate(column: string, ...args: unknown[]): this {
    return this.#datePart('date', 'and', column, args)
  }

  orWhereDate(column: string, value: unknown): this
  orWhereDate(column: string, operator: string, value: unknown): this
  orWhereDate(column: string, ...args: unknown[]): this {
    return this.#datePart('date', 'or', column, args)
  }

  whereYear(column: string, value: unknown): this
  whereYear(column: string, operator: string, value: unknown): this
  whereYear(column: string, ...args: unknown[]): this {
    return this.#datePart('year', 'and', column, args)
  }

  whereMonth(column: string, value: unknown): this
  whereMonth(column: string, operator: string, value: unknown): this
  whereMonth(column: string, ...args: unknown[]): this {
    return this.#datePart('month', 'and', column, args)
  }

  whereDay(column: string, value: unknown): this
  whereDay(column: string, operator: string, value: unknown): this
  whereDay(column: string, ...args: unknown[]): this {
    return this.#datePart('day', 'and', column, args)
  }

  whereTime(column: string, value: unknown): this
  whereTime(column: string, operator: string, value: unknown): this
  whereTime(column: string, ...args: unknown[]): this {
    return this.#datePart('time', 'and', column, args)
  }

  // Joins --------------------------------------------------------------------------------

  #join(
    method: 'join' | 'leftJoin' | 'rightJoin',
    table: string,
    first: string | ((join: JoinClause) => void),
    operator?: string,
    second?: string,
  ): this {
    if (typeof first === 'function') {
      const clause = new JoinClause()
      first(clause)
      return this.add('join', method, [table, new JoinClauses(clause.clauses)])
    }
    if (operator === undefined) {
      throw new InvalidQueryException(`${method}('${table}', ...) needs the columns to join on.`)
    }
    const [op, column] = second === undefined ? ['=', operator] : [assertOperator(operator), second]
    return this.add('join', method, [table, first, op, column])
  }

  /**
   * An inner join: `join('contacts', 'users.id', '=', 'contacts.user_id')`, or with a callback
   * for several conditions: `join('contacts', (join) => join.on(...).where('active', true))`.
   */
  join(table: string, callback: (join: JoinClause) => void): this
  join(table: string, first: string, second: string): this
  join(table: string, first: string, operator: string, second: string): this
  join(
    table: string,
    first: string | ((join: JoinClause) => void),
    operator?: string,
    second?: string,
  ): this {
    return this.#join('join', table, first, operator, second)
  }

  leftJoin(table: string, callback: (join: JoinClause) => void): this
  leftJoin(table: string, first: string, second: string): this
  leftJoin(table: string, first: string, operator: string, second: string): this
  leftJoin(
    table: string,
    first: string | ((join: JoinClause) => void),
    operator?: string,
    second?: string,
  ): this {
    return this.#join('leftJoin', table, first, operator, second)
  }

  rightJoin(table: string, callback: (join: JoinClause) => void): this
  rightJoin(table: string, first: string, second: string): this
  rightJoin(table: string, first: string, operator: string, second: string): this
  rightJoin(
    table: string,
    first: string | ((join: JoinClause) => void),
    operator?: string,
    second?: string,
  ): this {
    return this.#join('rightJoin', table, first, operator, second)
  }

  crossJoin(table: string): this {
    return this.add('join', 'crossJoin', [table])
  }

  // Grouping, ordering, limits ---------------------------------------------------------------

  groupBy(...columns: (Column | readonly Column[])[]): this {
    return this.add('group', 'groupBy', [columns.flat()])
  }

  groupByRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('group', 'groupByRaw', [new Expression(sql, bindings)])
  }

  /** `having count(*) > ?`. The column may be raw SQL. */
  having(column: Column, operator: string, value?: unknown): this {
    const [op, bound] = value === undefined ? ['=', operator] : [assertOperator(operator), value]
    return this.add('having', 'having', [column, op, bound])
  }

  orHaving(column: Column, operator: string, value?: unknown): this {
    const [op, bound] = value === undefined ? ['=', operator] : [assertOperator(operator), value]
    return this.add('having', 'orHaving', [column, op, bound])
  }

  havingRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('having', 'havingRaw', [new Expression(sql, bindings)])
  }

  /** Orders by a column. `direction` must be `asc` or `desc`, so user input is safe here. */
  orderBy(column: Column, direction: 'asc' | 'desc' | 'ASC' | 'DESC' | string = 'asc'): this {
    return this.add('order', 'orderBy', [column, assertDirection(direction)])
  }

  orderByDesc(column: Column): this {
    return this.orderBy(column, 'desc')
  }

  /** Newest first: `order by created_at desc`. */
  latest(column: Column = 'created_at'): this {
    return this.orderBy(column, 'desc')
  }

  /** Oldest first. */
  oldest(column: Column = 'created_at'): this {
    return this.orderBy(column, 'asc')
  }

  orderByRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.add('order', 'orderByRaw', [new Expression(sql, bindings)])
  }

  /** A random order. */
  inRandomOrder(): this {
    return this.orderByRaw(this.connection.driver === 'mysql' ? 'rand()' : 'random()')
  }

  /** Removes the orders, and optionally adds a new one. */
  reorder(column?: Column, direction: 'asc' | 'desc' = 'asc'): this {
    this.withoutClauses('order')
    return column === undefined ? this : this.orderBy(column, direction)
  }

  limit(count: number): this {
    this.withoutClauses('limit')
    return this.add('limit', 'limit', [Math.max(0, Math.trunc(count))])
  }

  /** Alias of {@link limit}. */
  take(count: number): this {
    return this.limit(count)
  }

  offset(count: number): this {
    this.withoutClauses('offset')
    return this.add('offset', 'offset', [Math.max(0, Math.trunc(count))])
  }

  /** Alias of {@link offset}. */
  skip(count: number): this {
    return this.offset(count)
  }

  /** The limit and offset for one page. */
  forPage(page: number, perPage = 15): this {
    return this.offset((Math.max(1, page) - 1) * perPage).limit(perPage)
  }

  /** Adds `union` with another query. */
  union(query: AnyQueryBuilder, all = false): this {
    return this.add('union', all ? 'unionAll' : 'union', [[query]])
  }

  unionAll(query: AnyQueryBuilder): this {
    return this.union(query, true)
  }

  /** `select ... for update`. Ignored on SQLite, which locks the whole database instead. */
  lockForUpdate(): this {
    return this.connection.driver === 'sqlite' ? this : this.add('lock', 'forUpdate', [])
  }

  /** `for share` (PostgreSQL) / `lock in share mode` (MySQL). Ignored on SQLite. */
  sharedLock(): this {
    return this.connection.driver === 'sqlite' ? this : this.add('lock', 'forShare', [])
  }

  /** Runs this query on the write connection, even when it only reads. */
  useWriteConnection(): this {
    this.writeMode = true
    return this
  }

  // Conditionals -----------------------------------------------------------------------------

  /** Applies `callback` when `value` is truthy, else `otherwise`. */
  when<V>(
    value: V,
    callback: (query: this, value: V) => unknown,
    otherwise?: (query: this, value: V) => unknown,
  ): this {
    if (value) callback(this, value)
    else otherwise?.(this, value)
    return this
  }

  /** Applies `callback` when `value` is falsy. */
  unless<V>(
    value: V,
    callback: (query: this, value: V) => unknown,
    otherwise?: (query: this, value: V) => unknown,
  ): this {
    if (!value) callback(this, value)
    else otherwise?.(this, value)
    return this
  }

  /** Passes the builder to `callback` and returns it. */
  tap(callback: (query: this) => unknown): this {
    callback(this)
    return this
  }

  // Running the query ---------------------------------------------------------------------

  /** @internal Runs a Knex query built for the right executor. */
  protected run<T>(
    mode: 'read' | 'write',
    build: (exec: Executor) => Knex.QueryBuilder | Knex.Raw,
  ): Promise<T> {
    return connectionInternals(this.connection).run<T>(this.writeMode ? 'write' : mode, build)
  }

  /** The rows, without turning them into results. */
  async getRows(columns?: readonly Column[]): Promise<Row[]> {
    const query =
      columns && columns.length > 0 && !this.hasClause('select')
        ? this.clone().select(...columns)
        : this
    return query.run<Row[]>('read', (exec) => query.toKnex(exec))
  }

  /** Runs the query and returns every row. */
  async get(columns?: readonly Column[]): Promise<Collection<R>> {
    return collect(await this.hydrate(await this.getRows(columns)))
  }

  /** The first row, or `undefined`. */
  async first(columns?: readonly Column[]): Promise<R | undefined> {
    const rows = await this.clone().limit(1).get(columns)
    return rows.first()
  }

  /** The first row, or `E_RECORD_NOT_FOUND` (a 404 in HTTP). */
  async firstOrFail(columns?: readonly Column[]): Promise<R> {
    const row = await this.first(columns)
    if (row === undefined) {
      throw new RecordNotFoundException(`No record found in [${this.tableName ?? 'query'}].`)
    }
    return row
  }

  /** The only matching row. Fails when there is none, or more than one. */
  async sole(columns?: readonly Column[]): Promise<R> {
    const rows = await this.clone().limit(2).get(columns)
    if (rows.count() === 0) {
      throw new RecordNotFoundException(`No record found in [${this.tableName ?? 'query'}].`)
    }
    if (rows.count() > 1) {
      throw new MultipleRecordsFoundException('More than one record matches the query.')
    }
    return rows.first() as R
  }

  /** The row with this `id`. */
  find(id: unknown, columns?: readonly Column[]): Promise<R | undefined> {
    return this.clone().where('id', id).first(columns)
  }

  /** One column of the first row. */
  async value<V = unknown>(column: string): Promise<V | undefined> {
    const row = await this.clone().select(column).limit(1).getRows()
    const first = row[0]
    if (first === undefined) return undefined
    const key =
      column
        .split(/\s+as\s+/i)
        .pop()
        ?.split('.')
        .pop() ?? column
    return first[key] as V
  }

  /**
   * One column of every row: `pluck('title')`. With `key`, a record keyed by another column:
   * `pluck('title', 'id')` → `{ 1: 'Hello', 2: 'World' }`.
   */
  async pluck<V = unknown>(column: string): Promise<Collection<V>>
  async pluck<V = unknown>(column: string, key: string): Promise<Record<string, V>>
  async pluck<V = unknown>(
    column: string,
    key?: string,
  ): Promise<Collection<V> | Record<string, V>> {
    const select = key === undefined ? [column] : [column, key]
    const rows = await this.clone()
      .select(...select)
      .getRows()
    const name = (c: string) =>
      c
        .split(/\s+as\s+/i)
        .pop()
        ?.split('.')
        .pop() ?? c
    if (key === undefined) return collect(rows.map((row) => row[name(column)] as V))
    const out: Record<string, V> = {}
    for (const row of rows) out[String(row[name(key)])] = row[name(column)] as V
    return out
  }

  /** True when the query matches at least one row. */
  async exists(): Promise<boolean> {
    const query = this.clone().withoutClauses('order', 'limit', 'offset')
    const rows = await query.run<Row[]>('read', (exec) =>
      query.toKnex(exec).clearSelect().clearOrder().select(exec.raw('1 as present')).limit(1),
    )
    return rows.length > 0
  }

  async doesntExist(): Promise<boolean> {
    return !(await this.exists())
  }

  // Aggregates ---------------------------------------------------------------------------

  async #aggregate(fn: 'count' | 'sum' | 'avg' | 'min' | 'max', column: Column): Promise<unknown> {
    const base = this.clone().withoutClauses('order', 'limit', 'offset')
    const needsWrap =
      base.hasClause('group') || base.hasClause('union') || base.hasClause('distinct')
    if (needsWrap) {
      const inner = this.clone().withoutClauses('order')
      return this.run<Row[]>('read', (exec) => {
        const outer = exec.queryBuilder()
        const aggregate = outer[fn] as (spec: unknown) => Knex.QueryBuilder
        return aggregate
          .call(outer, { aggregate: fn === 'count' ? '*' : column })
          .from(inner.toKnex(exec).as('aggregate_table'))
      }).then((rows) => rows[0]?.aggregate)
    }
    return this.run<Row[]>('read', (exec) => {
      // Selects may also come from subclasses (a relation's pivot columns): clear them all.
      const builder = base.toKnex(exec).clearSelect().clearOrder()
      const target = column instanceof Expression ? compileArg(column, exec) : column
      const aggregate = builder[fn] as (spec: unknown) => Knex.QueryBuilder
      return aggregate.call(
        builder,
        column instanceof Expression
          ? exec.raw(`${(column as Expression).sql} as aggregate`, column.bindings as never)
          : { aggregate: target },
      )
    }).then((rows) => rows[0]?.aggregate)
  }

  /** The number of matching rows. */
  async count(column: Column = '*'): Promise<number> {
    return toNumber(await this.#aggregate('count', column)) ?? 0
  }

  /** The sum of a column; 0 when no rows match. */
  async sum(column: Column): Promise<number> {
    return toNumber(await this.#aggregate('sum', column)) ?? 0
  }

  /** The average of a column, or null when no rows match. */
  async avg(column: Column): Promise<number | null> {
    return toNumber(await this.#aggregate('avg', column))
  }

  /** Alias of {@link avg}. */
  average(column: Column): Promise<number | null> {
    return this.avg(column)
  }

  /** The smallest value of a column, as the driver returns it. */
  min<V = unknown>(column: Column): Promise<V | null> {
    return this.#aggregate('min', column).then((value) => (value ?? null) as V | null)
  }

  /** The largest value of a column, as the driver returns it. */
  max<V = unknown>(column: Column): Promise<V | null> {
    return this.#aggregate('max', column).then((value) => (value ?? null) as V | null)
  }

  // Writing -------------------------------------------------------------------------------

  /** Inserts one row or many. Objects and arrays in values are stored as JSON. */
  async insert(values: Row | readonly Row[]): Promise<boolean> {
    const rows = Array.isArray(values) ? values : [values as Row]
    if (rows.length === 0) return true
    await this.run('write', (exec) =>
      this.toKnex(exec).insert(rows.map((row) => compileRow(row, exec))),
    )
    return true
  }

  /** Inserts a row and returns its auto-incrementing id. */
  async insertGetId(values: Row, sequence = 'id'): Promise<number | string> {
    const result = await this.run<unknown[]>('write', (exec) => {
      const query = this.toKnex(exec).insert(compileRow(values, exec))
      return this.connection.driver === 'pgsql' ? query.returning(sequence) : query
    })
    const first = result[0]
    const id = first !== null && typeof first === 'object' ? (first as Row)[sequence] : first
    return typeof id === 'string' && /^\d+$/.test(id) && Number.isSafeInteger(Number(id))
      ? Number(id)
      : (id as number | string)
  }

  /** Inserts rows, skipping the ones that break a unique index. Returns how many were inserted. */
  async insertOrIgnore(values: Row | readonly Row[]): Promise<number> {
    const rows = Array.isArray(values) ? values : [values as Row]
    if (rows.length === 0) return 0
    const result = await this.run<unknown>('write', (exec) =>
      this.toKnex(exec)
        .insert(rows.map((row) => compileRow(row, exec)))
        .onConflict()
        .ignore(),
    )
    return affectedRows(result, this.connection.driver, rows.length)
  }

  /** Inserts rows from a select: `insertUsing(['name'], DB.table('old').select('name'))`. */
  async insertUsing(columns: readonly string[], query: AnyQueryBuilder): Promise<number> {
    const result = await this.run<unknown>('write', (exec) =>
      exec.raw('insert into ?? (??) ?', [
        this.tableName ?? '',
        [...columns],
        query.toKnex(exec),
      ] as never),
    )
    return affectedRows(result, this.connection.driver, 0)
  }

  /** Updates the matching rows. Returns how many changed. */
  async update(values: Row): Promise<number> {
    const result = await this.run<unknown>('write', (exec) =>
      this.toKnex(exec).update(compileRow(values, exec)),
    )
    return typeof result === 'number' ? result : affectedRows(result, this.connection.driver, 0)
  }

  /** Adds to a column, and sets other columns in the same update. */
  increment(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.update({ ...extra, [column]: new Expression('?? + ?', [column, amount]) })
  }

  /** Subtracts from a column. */
  decrement(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.update({ ...extra, [column]: new Expression('?? - ?', [column, amount]) })
  }

  /** Deletes the matching rows, or the row with this `id`. Returns how many were deleted. */
  async delete(id?: unknown): Promise<number> {
    const query = id === undefined ? this : this.clone().where('id', id)
    const result = await query.run<unknown>('write', (exec) => query.toKnex(exec).delete())
    return typeof result === 'number' ? result : affectedRows(result, this.connection.driver, 0)
  }

  /** Deletes every row of the table and resets its auto-increment. */
  async truncate(): Promise<void> {
    await this.run('write', (exec) => this.toKnex(exec).truncate())
  }

  /**
   * Inserts rows, or updates them when a row with the same `uniqueBy` columns exists. `update`
   * lists the columns to update (default: every inserted column except `uniqueBy`).
   * MySQL decides by the table's unique indexes and ignores `uniqueBy`.
   */
  async upsert(
    values: Row | readonly Row[],
    uniqueBy: string | readonly string[],
    update?: readonly string[] | Row,
  ): Promise<number> {
    const rows = Array.isArray(values) ? values : [values as Row]
    if (rows.length === 0) return 0
    const unique = typeof uniqueBy === 'string' ? [uniqueBy] : [...uniqueBy]
    const columns = Object.keys(rows[0] as Row).filter((column) => !unique.includes(column))
    const result = await this.run<unknown>('write', (exec) => {
      const merge =
        update === undefined
          ? columns
          : Array.isArray(update)
            ? [...update]
            : compileRow(update as Row, exec)
      return this.toKnex(exec)
        .insert(rows.map((row) => compileRow(row, exec)))
        .onConflict(unique)
        .merge(merge as never)
    })
    return affectedRows(result, this.connection.driver, rows.length)
  }

  /** Updates the row matching `attributes`, or inserts `attributes` + `values`. */
  async updateOrInsert(attributes: Row, values: Row = {}): Promise<boolean> {
    if (await this.clone().where(attributes).exists()) {
      if (Object.keys(values).length === 0) return true
      return (await this.clone().where(attributes).limit(1).update(values)) >= 0
    }
    return this.insert({ ...attributes, ...values })
  }

  // Large results -------------------------------------------------------------------------

  #requireOrder(method: string): void {
    if (!this.hasClause('order')) {
      throw new InvalidQueryException(`${method}() needs an orderBy clause.`, {
        help: 'Add .orderBy(...) so each chunk sees the rows in a stable order, or use chunkById().',
      })
    }
  }

  /**
   * Runs `callback` on chunks of `size` rows. Return `false` from the callback to stop. Needs an
   * order. If the callback updates the rows it filters on, use {@link chunkById}.
   */
  async chunk(
    size: number,
    callback: (rows: Collection<R>, page: number) => unknown,
  ): Promise<boolean> {
    this.#requireOrder('chunk')
    for (let page = 1; ; page++) {
      const results = await this.clone().forPage(page, size).get()
      if (results.count() === 0) break
      if ((await callback(results, page)) === false) return false
      if (results.count() < size) break
    }
    return true
  }

  /** Chunks by the `id` column (`where id > last`), safe while the rows change. */
  async chunkById(
    size: number,
    callback: (rows: Collection<R>, page: number) => unknown,
    column = 'id',
    alias?: string,
  ): Promise<boolean> {
    let last: unknown
    for (let page = 1; ; page++) {
      const query = this.clone().withoutClauses('order', 'limit', 'offset')
      if (last !== undefined) query.where(column, '>', last)
      const rows = await query.orderBy(column).limit(size).getRows()
      if (rows.length === 0) break
      const results = collect(await this.hydrate(rows))
      if ((await callback(results, page)) === false) return false
      last = rows.at(-1)?.[alias ?? column.split('.').pop() ?? column]
      if (rows.length < size) break
    }
    return true
  }

  /** Every row as an async iterator, loaded `size` rows at a time. Needs an order. */
  async *lazy(size = 1000): AsyncGenerator<R, void, undefined> {
    this.#requireOrder('lazy')
    for (let page = 1; ; page++) {
      const rows = await this.clone().forPage(page, size).getRows()
      yield* await this.hydrate(rows)
      if (rows.length < size) return
    }
  }

  /** Like {@link lazy}, paging by the `id` column. */
  async *lazyById(size = 1000, column = 'id'): AsyncGenerator<R, void, undefined> {
    let last: unknown
    for (;;) {
      const query = this.clone().withoutClauses('order', 'limit', 'offset')
      if (last !== undefined) query.where(column, '>', last)
      const rows = await query.orderBy(column).limit(size).getRows()
      yield* await this.hydrate(rows)
      if (rows.length < size) return
      last = rows.at(-1)?.[column.split('.').pop() ?? column]
    }
  }

  /**
   * Every row as an async iterator, holding only a chunk in memory: `for await (const user of
   * DB.table('users').cursor())`. Pages by `id` unless the query has its own order.
   */
  cursor(): AsyncGenerator<R, void, undefined> {
    return this.hasClause('order') ? this.lazy() : this.lazyById()
  }

  // Pagination ------------------------------------------------------------------------------

  /** The total for `paginate()`: counts the query without its order, limit and offset. */
  protected countForPagination(): Promise<number> {
    return this.clone().withoutClauses('order', 'limit', 'offset').count()
  }

  /**
   * A page of results with the total, like Laravel's `paginate()`. The page number comes from
   * the request's `?page=` unless given.
   */
  async paginate(
    perPage = 15,
    options: { pageName?: string; page?: number; columns?: readonly Column[] } = {},
  ): Promise<LengthAwarePaginator<R>> {
    const pageName = options.pageName ?? 'page'
    const page = options.page ?? resolveCurrentPage(pageName)
    const total = await this.countForPagination()
    const items =
      total === 0 ? collect<R>([]) : await this.clone().forPage(page, perPage).get(options.columns)
    return new LengthAwarePaginator<R>(items.all(), total, perPage, page, { pageName })
  }

  /** A page of results without the total: one query, "previous" and "next" links only. */
  async simplePaginate(
    perPage = 15,
    options: { pageName?: string; page?: number; columns?: readonly Column[] } = {},
  ): Promise<Paginator<R>> {
    const pageName = options.pageName ?? 'page'
    const page = options.page ?? resolveCurrentPage(pageName)
    const rows = await this.clone()
      .offset((page - 1) * perPage)
      .limit(perPage + 1)
      .get(options.columns)
    return new Paginator<R>(rows.all(), perPage, page, { pageName })
  }

  /**
   * Keyset pagination for large tables and infinite scroll: the query must be ordered, and the
   * page is found with `where` on the order columns instead of an offset.
   */
  async cursorPaginate(
    perPage = 15,
    options: { cursorName?: string; cursor?: string | null; columns?: readonly Column[] } = {},
  ): Promise<CursorPaginator<R>> {
    this.#requireOrder('cursorPaginate')
    const cursorName = options.cursorName ?? 'cursor'
    const encoded = options.cursor === undefined ? resolveCurrentCursor(cursorName) : options.cursor
    const cursor = encoded ? Cursor.decode(encoded) : undefined
    const orders = this.clauses
      .filter((clause) => clause.kind === 'order' && clause.method === 'orderBy')
      .map((clause) => ({
        column: String(clause.args[0]),
        direction: clause.args[1] as 'asc' | 'desc',
      }))
    if (orders.length === 0) {
      throw new InvalidQueryException('cursorPaginate() needs orderBy() on columns, not raw SQL.')
    }
    const query = this.clone()
    const backward = cursor?.pointsToPreviousItems === true
    if (cursor !== undefined) {
      query.where((q) => {
        orders.forEach((order, index) => {
          q.orWhere((inner) => {
            for (const previous of orders.slice(0, index)) {
              inner.where(previous.column, cursor.parameter(previous.column))
            }
            const ascending = (order.direction === 'asc') !== backward
            inner.where(order.column, ascending ? '>' : '<', cursor.parameter(order.column))
          })
        })
      })
    }
    if (backward) {
      query.withoutClauses('order')
      for (const order of orders)
        query.orderBy(order.column, order.direction === 'asc' ? 'desc' : 'asc')
    }
    const rows = await query.limit(perPage + 1).getRows(options.columns)
    if (backward) rows.reverse()
    const items = await this.hydrate(rows)
    return new CursorPaginator<R>(items, rows, perPage, cursor, {
      cursorName,
      columns: orders.map((order) => order.column.split('.').pop() ?? order.column),
    })
  }

  // Debugging ------------------------------------------------------------------------------

  /** The SQL with `?` placeholders. */
  toSql(): string {
    return connectionInternals(this.connection).compile((exec) => this.toKnex(exec)).sql
  }

  /** The bindings, in placeholder order. */
  getBindings(): unknown[] {
    return connectionInternals(this.connection).compile((exec) => this.toKnex(exec)).bindings
  }

  /** The SQL with the bindings filled in. For debugging only: never run it. */
  toRawSql(): string {
    return connectionInternals(this.connection).compile((exec) => this.toKnex(exec)).raw
  }

  /** Prints the SQL and bindings, then returns the builder. */
  dump(): this {
    console.log(this.toSql(), inspect(this.getBindings(), { colors: false }))
    return this
  }
}

function affectedRows(result: unknown, driver: string, fallback: number): number {
  if (typeof result === 'number') return result
  if (Array.isArray(result)) {
    const header = result[0] as { affectedRows?: number } | undefined
    if (driver === 'mysql' && header && typeof header.affectedRows === 'number') {
      return header.affectedRows
    }
    if (driver === 'sqlite' && result.length === 1 && typeof result[0] === 'number') return fallback
  }
  if (result !== null && typeof result === 'object') {
    const value = result as { rowCount?: number; changes?: number; affectedRows?: number }
    return value.rowCount ?? value.changes ?? value.affectedRows ?? fallback
  }
  return fallback
}

function resolveCurrentCursor(name: string): string | null {
  return Cursor.currentResolver(name)
}

import type { Row } from '../query/builder.ts'
import { currentPath, currentQueryValue } from './paginator.ts'

/**
 * A position in an ordered result: the order columns' values of one row, and the direction.
 * Encoded as base64url JSON in `?cursor=`. A cursor is not signed: it only holds values the
 * client could filter on anyway, and they are used as bindings.
 */
export class Cursor {
  readonly parameters: Readonly<Record<string, unknown>>
  readonly pointsToNextItems: boolean

  constructor(parameters: Record<string, unknown>, pointsToNextItems = true) {
    this.parameters = parameters
    this.pointsToNextItems = pointsToNextItems
  }

  get pointsToPreviousItems(): boolean {
    return !this.pointsToNextItems
  }

  /** The value of one order column. */
  parameter(column: string): unknown {
    const key = column.split('.').pop() ?? column
    return this.parameters[key]
  }

  encode(): string {
    return Buffer.from(
      JSON.stringify({ ...this.parameters, _pointsToNextItems: this.pointsToNextItems }),
    ).toString('base64url')
  }

  /** Reads an encoded cursor. A malformed one is ignored (the first page is shown). */
  static decode(encoded: string): Cursor | undefined {
    try {
      const value = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
      const { _pointsToNextItems, ...parameters } = value as Record<string, unknown>
      for (const item of Object.values(parameters)) {
        if (item !== null && typeof item === 'object') return undefined
      }
      return new Cursor(parameters, _pointsToNextItems !== false)
    } catch {
      return undefined
    }
  }

  /** @internal Reads the cursor from the current request. */
  static currentResolver: (name: string) => string | null = currentQueryValue
}

/** Options of a {@link CursorPaginator}. */
export interface CursorPaginatorOptions {
  cursorName?: string
  /** The order columns, whose values make up the cursors. */
  columns: readonly string[]
  path?: string
}

/** A page of results found by keyset, made by `cursorPaginate()`. */
export class CursorPaginator<T> implements Iterable<T> {
  readonly perPage: number
  readonly cursor: Cursor | undefined
  readonly cursorName: string
  path: string
  readonly #items: T[]
  readonly #rows: Row[]
  readonly #hasMore: boolean
  readonly #columns: readonly string[]

  /** `items` and `rows` may hold one extra entry, which only says another page exists. */
  constructor(
    items: T[],
    rows: Row[],
    perPage: number,
    cursor: Cursor | undefined,
    options: CursorPaginatorOptions,
  ) {
    this.perPage = perPage
    this.cursor = cursor
    this.cursorName = options.cursorName ?? 'cursor'
    this.path = options.path ?? currentPath()
    this.#columns = options.columns
    this.#hasMore = items.length > perPage
    const backward = cursor?.pointsToPreviousItems === true
    // Going backward, the rows were fetched in reverse, so the extra one is at the start.
    const from = backward && this.#hasMore ? 1 : 0
    this.#items = items.slice(from, from + perPage)
    this.#rows = rows.slice(from, from + perPage)
  }

  all(): T[] {
    return [...this.#items]
  }

  count(): number {
    return this.#items.length
  }

  isEmpty(): boolean {
    return this.#items.length === 0
  }

  #cursorFor(row: Row | undefined, next: boolean): Cursor | undefined {
    if (row === undefined) return undefined
    const parameters: Record<string, unknown> = {}
    for (const column of this.#columns) parameters[column] = row[column]
    return new Cursor(parameters, next)
  }

  /** The cursor of the next page, or undefined on the last page. */
  nextCursor(): Cursor | undefined {
    const backward = this.cursor?.pointsToPreviousItems === true
    if (!backward && !this.#hasMore) return undefined
    return this.#cursorFor(this.#rows.at(-1), true)
  }

  /** The cursor of the previous page, or undefined on the first page. */
  previousCursor(): Cursor | undefined {
    if (this.cursor === undefined) return undefined
    if (this.cursor.pointsToPreviousItems && !this.#hasMore) return undefined
    return this.#cursorFor(this.#rows[0], false)
  }

  url(cursor: Cursor | undefined): string | null {
    if (cursor === undefined) return null
    const params = new URLSearchParams({ [this.cursorName]: cursor.encode() })
    return `${this.path}?${params.toString()}`
  }

  nextPageUrl(): string | null {
    return this.url(this.nextCursor())
  }

  previousPageUrl(): string | null {
    return this.url(this.previousCursor())
  }

  hasMorePages(): boolean {
    return this.nextCursor() !== undefined
  }

  /** Laravel's JSON shape for `cursorPaginate()`. */
  toJSON(): Record<string, unknown> {
    return {
      data: this.#items,
      path: this.path,
      per_page: this.perPage,
      next_cursor: this.nextCursor()?.encode() ?? null,
      next_page_url: this.nextPageUrl(),
      prev_cursor: this.previousCursor()?.encode() ?? null,
      prev_page_url: this.previousPageUrl(),
    }
  }

  [Symbol.iterator](): Iterator<T> {
    return this.#items[Symbol.iterator]()
  }
}

import { Application, RequestContext } from '@amphion/core'

/** What the paginators need from the current HTTP request (duck-typed, so http stays optional). */
interface RequestLike {
  query(): Record<string, unknown>
  query(key: string): unknown
  url(): string
}

/** Where `@amphion/http` puts the current request in the request scope's free storage. */
export const REQUEST_KEY: unique symbol = Symbol.for('amphion.http.request') as never

function currentRequest(): RequestLike | undefined {
  const request = RequestContext.get()?.data.get(REQUEST_KEY)
  return request !== null && typeof request === 'object' ? (request as RequestLike) : undefined
}

/** The current page: the request's `?page=`, or 1. */
export function resolveCurrentPage(pageName = 'page'): number {
  const value = Number(currentRequest()?.query(pageName))
  return Number.isInteger(value) && value >= 1 ? value : 1
}

/** One entry of a paginator's `links` (Laravel's pagination links). */
export interface PaginationLink {
  url: string | null
  label: string
  active: boolean
}

/** Options shared by the paginators. */
export interface PaginatorOptions {
  /** The query string name of the page number. Default `page`. */
  pageName?: string
  /** The URL path the links point to. Default: the current request's URL. */
  path?: string
}

/** The shared part of the paginators: items, links and query string handling. */
export abstract class AbstractPaginator<T> implements Iterable<T> {
  readonly perPage: number
  readonly currentPage: number
  readonly pageName: string
  /** The URL the links point to, without a query string. */
  path: string
  protected items: T[]
  protected query: Record<string, string> = {}
  protected fragmentValue: string | undefined

  constructor(items: T[], perPage: number, currentPage: number, options: PaginatorOptions = {}) {
    this.items = items
    this.perPage = perPage
    this.currentPage = currentPage
    this.pageName = options.pageName ?? 'page'
    this.path = options.path ?? currentRequest()?.url() ?? '/'
  }

  /** The URL of a page. */
  url(page: number): string {
    const params = new URLSearchParams({
      ...this.query,
      [this.pageName]: String(Math.max(1, page)),
    })
    return `${this.path}?${params.toString()}${this.fragmentValue ? `#${this.fragmentValue}` : ''}`
  }

  /** Adds query string values to every link. */
  appends(key: string | Record<string, unknown>, value?: unknown): this {
    const values = typeof key === 'string' ? { [key]: value } : key
    for (const [name, item] of Object.entries(values)) {
      if (name !== this.pageName && item !== undefined && item !== null)
        this.query[name] = String(item)
    }
    return this
  }

  /** Keeps the current request's query string in every link. */
  withQueryString(): this {
    const query = currentRequest()?.query()
    if (query) {
      for (const [name, value] of Object.entries(query)) {
        if (typeof value === 'string' || typeof value === 'number') this.appends(name, value)
      }
    }
    return this
  }

  /** Adds `#fragment` to every link. */
  fragment(fragment: string): this {
    this.fragmentValue = fragment
    return this
  }

  /** Changes the path the links point to. */
  withPath(path: string): this {
    this.path = path
    return this
  }

  /** The items on this page. */
  all(): T[] {
    return [...this.items]
  }

  /** The number of items on this page. */
  count(): number {
    return this.items.length
  }

  isEmpty(): boolean {
    return this.items.length === 0
  }

  isNotEmpty(): boolean {
    return this.items.length > 0
  }

  /** The position of the first item (1-based), or null when the page is empty. */
  firstItem(): number | null {
    return this.items.length === 0 ? null : (this.currentPage - 1) * this.perPage + 1
  }

  /** The position of the last item, or null when the page is empty. */
  lastItem(): number | null {
    const first = this.firstItem()
    return first === null ? null : first + this.items.length - 1
  }

  onFirstPage(): boolean {
    return this.currentPage <= 1
  }

  /** The URL of the previous page, or null on the first. */
  previousPageUrl(): string | null {
    return this.currentPage > 1 ? this.url(this.currentPage - 1) : null
  }

  /** The URL of the next page, or null on the last. */
  nextPageUrl(): string | null {
    return this.hasMorePages() ? this.url(this.currentPage + 1) : null
  }

  /** True when there is more than one page. */
  hasPages(): boolean {
    return this.currentPage > 1 || this.hasMorePages()
  }

  /** Replaces each item, keeping the page information (`through()` in Laravel). */
  through<U>(callback: (item: T, index: number) => U): this {
    this.items = this.items.map(callback as never) as never
    return this
  }

  abstract hasMorePages(): boolean

  abstract toJSON(): Record<string, unknown>

  [Symbol.iterator](): Iterator<T> {
    return this.items[Symbol.iterator]()
  }
}

/** A page of results that knows the total, made by `paginate()`. */
export class LengthAwarePaginator<T> extends AbstractPaginator<T> {
  readonly total: number

  constructor(
    items: T[],
    total: number,
    perPage: number,
    currentPage: number,
    options: PaginatorOptions = {},
  ) {
    super(items, perPage, currentPage, options)
    this.total = total
  }

  /** The number of the last page (1 when there are no results). */
  lastPage(): number {
    return Math.max(1, Math.ceil(this.total / this.perPage))
  }

  hasMorePages(): boolean {
    return this.currentPage < this.lastPage()
  }

  /**
   * Laravel's link list: previous, the page numbers (with `...` gaps on long lists, three pages
   * on each side of the current one), next.
   */
  linkCollection(onEachSide = 3): PaginationLink[] {
    const last = this.lastPage()
    const pages: (number | '...')[] = []
    if (last <= onEachSide * 2 + 6) {
      for (let page = 1; page <= last; page++) pages.push(page)
    } else {
      const start = Math.max(1, Math.min(this.currentPage - onEachSide, last - onEachSide * 2))
      const end = Math.min(last, start + onEachSide * 2)
      if (start > 1) pages.push(1)
      if (start > 3) pages.push('...')
      else if (start === 3) pages.push(2)
      for (let page = start; page <= end; page++) pages.push(page)
      if (end < last - 2) pages.push('...')
      else if (end === last - 2) pages.push(last - 1)
      if (end < last) pages.push(last)
    }
    return [
      {
        url: this.previousPageUrl(),
        label: label('pagination.previous', '&laquo; Previous'),
        active: false,
      },
      ...pages.map((page) =>
        page === '...'
          ? { url: null, label: '...', active: false }
          : { url: this.url(page), label: String(page), active: page === this.currentPage },
      ),
      { url: this.nextPageUrl(), label: label('pagination.next', 'Next &raquo;'), active: false },
    ]
  }

  /** Laravel's JSON shape for `paginate()`. */
  toJSON(): Record<string, unknown> {
    return {
      current_page: this.currentPage,
      data: this.items,
      first_page_url: this.url(1),
      from: this.firstItem(),
      last_page: this.lastPage(),
      last_page_url: this.url(this.lastPage()),
      links: this.linkCollection(),
      next_page_url: this.nextPageUrl(),
      path: this.path,
      per_page: this.perPage,
      prev_page_url: this.previousPageUrl(),
      to: this.lastItem(),
      total: this.total,
    }
  }
}

/** A page of results without the total, made by `simplePaginate()`. */
export class Paginator<T> extends AbstractPaginator<T> {
  readonly #hasMore: boolean

  /** `items` may hold one more than `perPage`: that extra item only says a next page exists. */
  constructor(items: T[], perPage: number, currentPage: number, options: PaginatorOptions = {}) {
    super(items.slice(0, perPage), perPage, currentPage, options)
    this.#hasMore = items.length > perPage
  }

  hasMorePages(): boolean {
    return this.#hasMore
  }

  /** Laravel's JSON shape for `simplePaginate()`. */
  toJSON(): Record<string, unknown> {
    return {
      current_page: this.currentPage,
      data: this.items,
      first_page_url: this.url(1),
      from: this.firstItem(),
      next_page_url: this.nextPageUrl(),
      path: this.path,
      per_page: this.perPage,
      prev_page_url: this.previousPageUrl(),
      to: this.lastItem(),
    }
  }
}

/** @internal The request's query value for a cursor. */
export function currentQueryValue(name: string): string | null {
  const value = currentRequest()?.query(name)
  return typeof value === 'string' && value !== '' ? value : null
}

/** @internal The current request's URL, for cursor links. */
export function currentPath(): string {
  return currentRequest()?.url() ?? '/'
}

/** Where `@amphion/translation` puts its translator, found without depending on it. */
const TRANSLATOR_KEY = Symbol.for('amphion.translation.translator')

/** A link label in the current locale (`lang/<locale>/pagination.json`), else Laravel's English. */
function label(key: string, english: string): string {
  const app = Application.getInstance()
  if (!app?.bound(TRANSLATOR_KEY)) return english
  const translator = app.make(TRANSLATOR_KEY) as {
    translate(key: string, params: Record<string, unknown>): string | undefined
  }
  return translator.translate(key, {}) ?? english
}

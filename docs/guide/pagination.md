# Pagination

The query builder and the [ORM](./eloquent) paginate results, as in Laravel. The current page comes from the request's `?page=` query string.

```ts
import type { HttpContext } from '@amphion/http'
import { DB } from '@amphion/database'

export default class UsersController {
  async index(_ctx: HttpContext) {
    return DB.table('users').orderBy('id').paginate(15)
  }
}
```

The response is Laravel's JSON:

```json
{
  "current_page": 1,
  "data": [{ "id": 1, "name": "Ada" }],
  "first_page_url": "http://localhost/users?page=1",
  "from": 1,
  "last_page": 4,
  "last_page_url": "http://localhost/users?page=4",
  "links": [{ "url": null, "label": "&laquo; Previous", "active": false }],
  "next_page_url": "http://localhost/users?page=2",
  "path": "http://localhost/users",
  "per_page": 15,
  "prev_page_url": null,
  "to": 15,
  "total": 50
}
```

With [`@amphion/translation`](./localization#validation-and-other-messages), the labels of `links` ("&laquo; Previous", "Next &raquo;") come from `lang/<locale>/pagination.json`.

## Three paginators

| Method | Queries | Use it for |
| --- | --- | --- |
| `paginate(perPage)` | two (a count and the page) | page numbers and a total |
| `simplePaginate(perPage)` | one | "previous" and "next" links only |
| `cursorPaginate(perPage)` | one, without an offset | infinite scroll and large tables |

Models paginate the same way: `await Post.query().latest().paginate()` uses the model's `perPage`, 15 by default.

### Cursor pagination

A cursor paginator finds the next page with a `where` on the order columns instead of an offset, so a page loads as fast at row one million as at row one. The query must be ordered by columns, and the order should be unique (end with the primary key):

```ts
import { DB } from '@amphion/database'

const page = await DB.table('users').orderBy('created_at', 'desc').orderBy('id', 'desc').cursorPaginate(15)
page.nextPageUrl() // http://localhost/users?cursor=eyJjcmVhdGVk...
```

The cursor holds the order columns' values of the last row, as base64 JSON. It is not signed: it only holds values the client could filter on anyway, and they go into the query as bindings.

## Options and links

```ts
import { DB } from '@amphion/database'

const page = await DB.table('users').orderBy('id').paginate(15, { pageName: 'users', page: 2 })
page.appends({ sort: 'votes' }) // adds ?sort=votes to every link
page.withQueryString() // keeps the current query string in every link
page.withPath('/admin/users') // links to another path
page.fragment('list') // adds #list
```

A paginator also has:
- `all()`, `count()`, `isEmpty()`, `firstItem()` and `lastItem()`;
- `currentPage`, `perPage` and `total` (`paginate()` only);
- `lastPage()`, `hasPages()`, `hasMorePages()`, `onFirstPage()`;
- `previousPageUrl()`, `nextPageUrl()`, `url(page)` and `linkCollection()`.

It is iterable: `for (const user of page)`.

[API resources](./eloquent-serialization#api-resources) wrap a paginator in `data`, `links` and `meta`, as in Laravel.

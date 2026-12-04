# @amphion/orm: rules for agents

Eloquent-style models, relations, factories and API resources. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Laravel's Eloquent is the reference.** New methods take Eloquent's names and behaviour. Deviations need a reason Node gives, written in the docs (the "Different from Laravel" boxes) and in plan §8. The known ones are listed at the end of this file.
2. **Models are Proxies.** The constructor returns a Proxy, so `post.title` reads the attribute. Consequences:
   - `Model` has no `#private` members: a method called on the proxy has the proxy as `this`, and private brand checks fail.
   - Internal members start with `$` (`$attributes`, `$castOf()`), which keeps them apart from column names.
   - The proxy writes own fields directly and caches each class's prototype keys; keep `benchmarks/micro/model.bench.ts` in mind when touching it.
3. **Settings are static fields that `Model` does not declare** (`table`, `fillable`, `casts`, `scopes`, `softDeletes`, `newFactory`...), so subclasses need no `override`. Read them through `modelMeta()`, which caches them per class and runs the model's static `booted()` once. The same goes for `JsonResource`'s `toArray()` and `with()`.
4. **Keep `Model` covariant.** No method of `Model` may return a type that holds `this` inside an invariant container (`ModelQueryBuilder<this>`, `Collection<this>`). Otherwise subclasses stop being assignable to `Model`. `tests` type-check user-style models (playground, docs) for this.
5. **Relations are methods; loaded relations are read with `getRelation()`.** Reading an unloaded relation is `E_LAZY_LOADING`, never a hidden query. Relations extend `ModelQueryBuilder` and add their constraints in `relationClauses()`, at compile time.
6. **Mass assignment is guarded by default.** `guarded` defaults to `['*']`. Never weaken that default, and never make `forceFill()` the path that `create()` / `fill()` take.
7. **Hidden stays hidden.** Serialization (`toJSON()`, resources, paginators) must respect `hidden` / `visible`. A new serialization path needs a test that a hidden attribute does not appear.
8. **Implicit route model binding needs the model in the action's `static methods`** (Amphion's type-hint). Never bind a parameter by name alone: it would change routes that never asked for a model.
9. **Dates are Temporal values**, stored as UTC text. `temporal.ts` installs `temporal-polyfill` only when `globalThis.Temporal` is missing (Node 24). Tests run on Node 24 and 26.

Known differences from Laravel:
- `getRelation('posts')` instead of `$user->posts`;
- getters and setters instead of `Attribute::make()`;
- `static scopes` instead of `scopeX()` methods;
- `static newFactory()`, and `this.faker` loaded on first use (Faker is an optional peer dependency, so models, which import their factories, never load it);
- no magic `hasPosts()` / `forUser()` factory methods;
- Temporal instead of Carbon.
